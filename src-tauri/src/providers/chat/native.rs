// Preserve provider call IDs, argument fragments and signed reasoning on tool turns.
// Plain answers continue through the regular streaming decoder.
use super::*;

#[derive(Default)]
pub(super) struct Native {
    pub reply: Value,
    fragments: std::collections::BTreeMap<usize, String>,
}

fn append(value: &mut Value, delta: &Value) {
    if let Some(s) = delta.as_str() {
        if let Value::String(text) = value {
            text.push_str(s)
        } else {
            *value = s.into()
        }
    }
}

impl Native {
    pub fn capture(&mut self, v: &Value, anthropic: bool) -> Result<bool> {
        let invalid = "Invalid tool call.";
        if anthropic {
            if self.reply.is_null() {
                self.reply = json!({"content":[]})
            }
            let index = v["index"].as_u64().unwrap_or(0) as usize;
            let blocks = self.reply["content"].as_array_mut().unwrap();
            match v["type"].as_str() {
                Some("content_block_start") => {
                    if index != blocks.len() || index >= 32 {
                        return Err(invalid.into());
                    }
                    blocks.push(v["content_block"].clone())
                }
                Some("content_block_delta") => {
                    let block = blocks.get_mut(index).ok_or(invalid)?;
                    let delta = &v["delta"];
                    if let Some(s) = delta["partial_json"].as_str() {
                        self.fragments.entry(index).or_default().push_str(s)
                    }
                    for key in ["thinking", "text", "signature"] {
                        if delta[key].is_string() {
                            append(&mut block[key], &delta[key])
                        }
                    }
                }
                Some("content_block_stop") => {
                    if let Some(s) = self.fragments.remove(&index) {
                        let block = blocks.get_mut(index).ok_or(invalid)?;
                        if !s.trim().is_empty() || block["name"] != tools::SPELLING {
                            block["input"] = serde_json::from_str(&s).map_err(|_| invalid)?;
                        }
                    }
                }
                Some("message_delta") if v["delta"]["stop_reason"] == "tool_use" => {
                    if !self.fragments.is_empty() {
                        return Err(invalid.into());
                    }
                    self.reply["stop_reason"] = "tool_use".into();
                    return Ok(true);
                }
                _ => (),
            }
        } else {
            if self.reply.is_null() {
                self.reply = json!({"choices":[{"message":{"role":"assistant","tool_calls":[]}}]})
            }
            let choice = &v["choices"][0];
            let delta = choice.get("delta").unwrap_or(&choice["message"]);
            let msg = &mut self.reply["choices"][0]["message"];
            for key in ["content", "reasoning_content", "reasoning"] {
                if delta[key].is_string() {
                    append(&mut msg[key], &delta[key])
                }
            }
            let list = msg["tool_calls"].as_array_mut().unwrap();
            for item in delta["tool_calls"].as_array().into_iter().flatten() {
                let i = item["index"].as_u64().unwrap_or(0) as usize;
                if i > list.len() || i >= tools::MAX_CALLS {
                    return Err(invalid.into());
                }
                if i == list.len() {
                    list.push(json!({"type":"function","function":{}}))
                }
                let target = &mut list[i];
                append(&mut target["id"], &item["id"]);
                append(&mut target["function"]["name"], &item["function"]["name"]);
                let args = &item["function"]["arguments"];
                let accumulated = &mut target["function"]["arguments"];
                if args.is_object() && accumulated.is_null() {
                    *accumulated = args.clone();
                } else if args.is_string() && !accumulated.is_object() {
                    append(accumulated, args);
                } else if !args.is_null() {
                    return Err(invalid.into());
                }
            }
            if choice["finish_reason"] == "tool_calls" {
                self.reply["choices"][0]["finish_reason"] = "tool_calls".into();
                return Ok(true);
            }
        }
        Ok(false)
    }
    pub fn has_calls(&self, anthropic: bool) -> bool {
        if anthropic {
            self.reply["content"]
                .as_array()
                .is_some_and(|a| a.iter().any(|b| b["type"] == "tool_use"))
        } else {
            self.reply["choices"][0]["message"]["tool_calls"]
                .as_array()
                .is_some_and(|a| !a.is_empty())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn streamed_arguments_and_signed_blocks_survive_chunk_boundaries() {
        for anthropic in [false, true] {
            let events = if anthropic {
                vec![
                    json!({"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}),
                    json!({"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"signed"}}),
                    json!({"type":"content_block_stop","index":0}),
                    json!({"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"a","name":"search_recording","input":{}}}),
                    json!({"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\"query\":\"定"}}),
                    json!({"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"价\"}"}}),
                    json!({"type":"content_block_stop","index":1}),
                    json!({"type":"message_delta","delta":{"stop_reason":"tool_use"}}),
                ]
            } else {
                vec![
                    json!({"choices":[{"delta":{"tool_calls":[{"index":0,"id":"a","function":{"name":"search_recording","arguments":"{\"query\":\"定"}}]}}]}),
                    json!({"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"价\"}"}}]},"finish_reason":"tool_calls"}]}),
                ]
            };
            let mut native = Native::default();
            let mut stream = ChatStream {
                anthropic,
                native: Some(&mut native),
                ..Default::default()
            };
            let mut done = false;
            for v in events {
                for chunk in format!("data: {v}\n\n").as_bytes().chunks(7) {
                    done = stream
                        .push(chunk, &mut |_| panic!("leaked tool data"))
                        .unwrap();
                }
            }
            assert!(done && native.has_calls(anthropic));
            if anthropic {
                assert_eq!(native.reply["content"][0]["signature"], "signed");
                assert_eq!(native.reply["content"][1]["input"]["query"], "定价");
            } else {
                assert_eq!(
                    native.reply["choices"][0]["message"]["tool_calls"][0]["function"]["arguments"],
                    r#"{"query":"定价"}"#
                );
            }
        }
    }
}
