//! Standalone social messages use the selected model without recording context.
use super::*;

impl Ask {
    pub(super) fn is_greeting(&self) -> bool {
        if self.explicit_focus
            || self.scope == Scope::Focus
            || self.recap
            || self.new_note
            || self.proofread
            || self.timestamp.is_some()
            || !self.mentions.is_empty()
        {
            return false;
        }
        let text = self.question.trim();
        text.len() <= 80
            && matches!(
                text.trim_end_matches(['.', '!', '?', '。', '！', '？', '👋', '😊'])
                    .trim_end()
                    .to_ascii_lowercase()
                    .as_str(),
                "hi" | "hello"
                    | "hey"
                    | "hi there"
                    | "hello there"
                    | "good morning"
                    | "good afternoon"
                    | "good evening"
                    | "thanks"
                    | "thank you"
                    | "thanks a lot"
                    | "你好"
                    | "您好"
                    | "嗨"
                    | "哈喽"
                    | "早上好"
                    | "下午好"
                    | "晚上好"
                    | "谢谢"
                    | "谢谢你"
            )
    }
}

fn payload(config: &Config, question: &str) -> Value {
    const PROMPT: &str = "Reply naturally in one short sentence in the user's language.";
    let mut body =
        json!({"model":config.model,"stream":true,"messages":[{"role":"user","content":question}]});
    let cap = context::output_limit(config).unwrap_or(512).min(512);
    if config.protocol == "anthropic" {
        body["system"] = PROMPT.into();
        body["max_tokens"] = cap.into();
    } else {
        body["messages"]
            .as_array_mut()
            .unwrap()
            .insert(0, json!({"role":"system","content":PROMPT}));
        body["max_completion_tokens"] = cap.into();
    }
    body
}

pub(super) async fn send(
    db: &Store,
    api: &Api,
    ask: Ask,
    deadline: Duration,
    mut emit: impl FnMut(ChatDelta),
) -> Result<()> {
    let question = ask.question.trim();
    let token = db
        .interactive
        .lock()
        .unwrap()
        .get(&(ask.id.clone(), ask.request.clone()))
        .cloned()
        .unwrap_or_default();
    db.start_greeting(
        &ask.id,
        Active {
            thread: ask.thread,
            request: ask.request.clone(),
            retry: ask.retry,
            mentions: vec![],
            token: token.clone(),
        },
        question,
        &api.config.model,
    )?;
    emit(ChatDelta::Start);
    let mut answer = String::new();
    let mut thinking = String::new();
    let work = api.stream_chat(payload(&api.config, question), false, |chunk| {
        match &chunk {
            ChatDelta::Answer(s) => answer.push_str(s),
            ChatDelta::Thinking(s) => thinking.push_str(s),
            _ => (),
        }
        emit(chunk);
    });
    let result = tokio::select! {
        biased;
        _=token.cancelled()=>Ok(()),
        result=tokio::time::timeout(deadline,work)=>result.unwrap_or_else(|_|Err(STALLED.into()))
    };
    // Keep it in the visible thread without displacing evidence for follow-ups.
    db.finish_reply(&ask.id, &ask.request, &answer, &thinking, result, None)
}
