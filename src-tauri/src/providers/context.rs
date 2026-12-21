use super::*;

// A common local estimate for gateways with different, often undisclosed tokenizers.
// Count provider text literally, including strings that resemble special tokens.
pub(super) fn tokens(text: &str) -> usize {
    tiktoken_rs::o200k_base_singleton().count_ordinary(text)
}

const TOO_LARGE: &str = "The input and reply budget exceed the selected context window.";

pub(super) fn remaining(config: &Config, text: &str) -> Result<usize> {
    let window = (config.context_window as usize).min(
        config
            .model_context_limit
            .map_or(usize::MAX, |n| n.get() as usize),
    );
    // Auto on Chat Completions stays unset on the wire. Reserve space locally.
    let output = match config.max_output_tokens {
        Some(n) => n.get() as usize,
        None if config.protocol == "anthropic" => 4096,
        None => 4096.min(window / 4),
    };
    window
        .saturating_sub(output)
        .checked_sub(tokens(text) + 32) // framing for instructions and current message
        .ok_or_else(|| TOO_LARGE.into())
}

fn reported_limit(info: &Value) -> Option<u32> {
    [
        "context_length",
        "max_context_length",
        "max_model_len",
        "max_input_tokens",
        "context_window",
    ]
    .iter()
    .filter_map(|key| u32::try_from(info[*key].as_u64()?).ok())
    .filter(|&n| n > 0)
    .min()
}

impl Api {
    // Only probe during an explicit connection test. Some gateways expose
    // completions but no model metadata, which is still a valid connection.
    pub(super) async fn model_context_limit(&self) -> Option<u32> {
        let config = &self.config;
        let mut url = reqwest::Url::parse(&config.url).ok()?;
        let anthropic = config.protocol == "anthropic";
        if !anthropic && url.host_str() == Some("api.openai.com") {
            return tiktoken_rs::model::get_context_size(&config.model)
                .and_then(|n| u32::try_from(n).ok());
        }
        {
            let mut path = url.path_segments_mut().ok()?;
            path.pop_if_empty();
            if anthropic {
                path.extend(["v1", "models", &config.model]);
            } else {
                path.push("models");
            }
        }
        let result = self
            .send(self.client.get(url).timeout(Duration::from_secs(3)))
            .await
            .ok()?;
        if anthropic {
            return reported_limit(&result);
        }
        let model = result["data"]
            .as_array()?
            .iter()
            .find(|m| m["id"] == config.model)?;
        reported_limit(model)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn input_budget_respects_preset_reported_limit_and_output_reserve() {
        let mut config = Config::default();
        let text = " meeting".repeat(35_000);
        assert_eq!(remaining(&config, &text).unwrap_err(), TOO_LARGE);
        for (preset, size) in [
            (ContextWindow::K64, 65536),
            (ContextWindow::K128, 131072),
            (ContextWindow::K256, 262144),
        ] {
            config.context_window = preset;
            assert_eq!(remaining(&config, &text).unwrap(), size - 4096 - 35000 - 32);
        }
        config.model_context_limit = std::num::NonZeroU32::new(40_000);
        config.max_output_tokens = std::num::NonZeroU32::new(8192);
        assert!(remaining(&config, &text).is_err());
        assert_eq!(
            reported_limit(&json!({"context_length":128000, "max_tokens":4096})),
            Some(128000)
        );
        assert_eq!(reported_limit(&json!({"max_tokens":4096})), None);
    }
}
