use super::*;
use std::num::NonZeroU32;

// A common local estimate for gateways with different, often undisclosed tokenizers.
// Count provider text literally, including strings that resemble special tokens.
pub(super) fn tokens(text: &str) -> usize {
    tiktoken_rs::o200k_base_singleton().count_ordinary(text)
}

const TOO_LARGE: &str = "The input and reply budget exceed the selected context window.";
const DEFAULT_REPLY: usize = 8192;

pub(super) fn output_limit(config: &Config) -> Option<usize> {
    match (config.max_output_tokens, config.model_output_limit) {
        (Some(requested), Some(model)) => Some(requested.min(model)),
        (requested, model) => requested.or(model),
    }
    .map(|n| n.get() as usize)
}

pub(super) fn budget(config: &Config) -> (usize, usize) {
    let reported = config.model_context_limit.map(|n| n.get() as usize);
    let window = match config.context_window {
        ContextWindow::Auto => reported.unwrap_or(ContextWindow::K256 as usize),
        size => (size as usize).min(reported.unwrap_or(usize::MAX)),
    };
    // Keep the same room for a reply as Auto while fitting sources and history.
    // A larger configured ceiling can use any space left after that.
    let reserve = output_limit(config)
        .unwrap_or(DEFAULT_REPLY)
        .min(DEFAULT_REPLY)
        .min(window / 4)
        .max(1);
    (window, reserve)
}

#[derive(Debug)]
pub(super) struct Budget {
    available: usize,
    reserve: usize,
}

impl Budget {
    pub(super) fn new(config: &Config, text: &str) -> Result<Self> {
        let (window, reserve) = budget(config);
        let available = window.saturating_sub(tokens(text) + 32); // message framing
        if available < reserve {
            return Err(TOO_LARGE.into());
        }
        Ok(Self { available, reserve })
    }

    pub(super) fn include_turn(&mut self, cost: usize) -> bool {
        if cost > self.available - self.reserve {
            return false;
        }
        self.available -= cost;
        true
    }

    pub(super) fn apply(self, config: &Config, payload: &mut Value) {
        self.apply_limit(config, payload, None)
    }

    pub(super) fn apply_limit(
        self,
        config: &Config,
        payload: &mut Value,
        default_ceiling: Option<usize>,
    ) {
        let anthropic = config.protocol == "anthropic";
        let Some(limit) = output_limit(config)
            .or(default_ceiling)
            .or(anthropic.then_some(DEFAULT_REPLY))
        else {
            // Let the OpenAI-compatible server choose the final reply limit.
            return;
        };
        let field = if anthropic || config.legacy_max_tokens {
            "max_tokens"
        } else {
            "max_completion_tokens"
        };
        payload[field] = limit.min(self.available).into();
    }
}

fn smallest(values: &[&Value]) -> Option<NonZeroU32> {
    values
        .iter()
        .filter_map(|value| NonZeroU32::new(u32::try_from(value.as_u64()?).ok()?))
        .min()
}

fn reported_limits(info: &Value, anthropic: bool) -> ModelLimits {
    let top = &info["top_provider"];
    ModelLimits {
        context_limit: smallest(&[
            &info["context_length"],
            &info["max_context_length"],
            &info["max_model_len"],
            &info["max_input_tokens"],
            &info["context_window"],
            &top["context_length"],
        ]),
        output_limit: smallest(&[
            &info["max_output_tokens"],
            &info["max_completion_tokens"],
            &top["max_completion_tokens"],
            if anthropic {
                &info["max_tokens"]
            } else {
                &Value::Null
            },
        ]),
    }
}

impl Api {
    // Apply discovery to this request's copy only. Never send recording content
    // in the metadata request or require discovery for a working gateway.
    pub(super) async fn resolve_limits(&mut self, db: &Store) {
        self.apply_limits(db, true).await;
    }

    // A compact Chat turn can start without a metadata round trip.
    // Keep the conservative fallback local to this turn and out of the cache.
    pub(super) async fn cached_chat_limits(&mut self, db: &Store) {
        self.apply_limits(db, false).await;
        if self.config.context_window == ContextWindow::Auto
            && self.config.model_context_limit.is_none()
        {
            self.config.model_context_limit = NonZeroU32::new(32_768);
        }
    }

    async fn apply_limits(&mut self, db: &Store, discover: bool) {
        let c = &self.config;
        let need_context =
            c.context_window == ContextWindow::Auto && c.model_context_limit.is_none();
        let need_output = c.max_output_tokens.is_none() && c.model_output_limit.is_none();
        if !need_context && !need_output {
            return;
        }
        let cached = db
            .model_limits
            .lock()
            .await
            .get(&c.id)
            .filter(|(saved, _)| saved == c)
            .map(|(_, limits)| *limits);
        let limits = match cached {
            Some(limits) => limits,
            None if !discover => return,
            None => {
                let limits = self.model_limits().await.unwrap_or_default();
                db.model_limits
                    .lock()
                    .await
                    .insert(c.id.clone(), (c.clone(), limits));
                limits
            }
        };
        self.config.model_context_limit = self.config.model_context_limit.or(limits.context_limit);
        self.config.model_output_limit = self.config.model_output_limit.or(limits.output_limit);
    }

    pub(super) async fn model_limits(&self) -> Option<ModelLimits> {
        let config = &self.config;
        let mut url = reqwest::Url::parse(&config.url).ok()?;
        let anthropic = config.protocol == "anthropic";
        if !anthropic && url.host_str() == Some("api.openai.com") {
            return Some(ModelLimits {
                context_limit: tiktoken_rs::model::get_context_size(&config.model)
                    .and_then(|n| u32::try_from(n).ok())
                    .and_then(NonZeroU32::new),
                output_limit: None,
            });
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
        let model = if anthropic {
            &result
        } else {
            result["data"]
                .as_array()?
                .iter()
                .find(|m| m["id"] == config.model)?
        };
        Some(reported_limits(model, anthropic))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn input_budget_respects_preset_reported_limit_and_output_reserve() {
        let mut config = Config {
            context_window: ContextWindow::K32,
            ..Default::default()
        };
        let text = " meeting".repeat(35_000);
        assert_eq!(Budget::new(&config, &text).unwrap_err(), TOO_LARGE);
        for (preset, size) in [
            (ContextWindow::K64, 65536),
            (ContextWindow::K128, 131072),
            (ContextWindow::K256, 262144),
        ] {
            config.context_window = preset;
            let budget = Budget::new(&config, &text).unwrap();
            assert_eq!(budget.available, size - 35000 - 32);
            assert_eq!(budget.reserve, 8192.min(size / 4));
        }
        config.model_context_limit = std::num::NonZeroU32::new(40_000);
        config.max_output_tokens = std::num::NonZeroU32::new(8192);
        assert_eq!(Budget::new(&config, &text).unwrap_err(), TOO_LARGE);
        config.model_context_limit = std::num::NonZeroU32::new(45_000);
        let mut budget = Budget::new(&config, &text).unwrap();
        assert!(!budget.include_turn(2000));
        let mut body = json!({});
        budget.apply(&config, &mut body);
        assert_eq!(body["max_completion_tokens"], 8192);
    }

    #[test]
    fn automatic_limits_use_independent_provider_ceilings() {
        let mut config = Config::default();
        assert_eq!(budget(&config).0, 262_144);
        let limits = reported_limits(
            &json!({"context_length":1_000_000, "top_provider":{"max_completion_tokens":64_000}}),
            false,
        );
        config.model_context_limit = limits.context_limit;
        config.model_output_limit = limits.output_limit;
        assert_eq!(budget(&config), (1_000_000, 8192));
        let mut body = json!({});
        Budget::new(&config, "Hello")
            .unwrap()
            .apply(&config, &mut body);
        assert_eq!(body["max_completion_tokens"], 64_000);
        Budget::new(&config, "Hello")
            .unwrap()
            .apply_limit(&config, &mut body, Some(8192));
        assert_eq!(body["max_completion_tokens"], 64_000);
        config.model_output_limit = None;
        let mut default_body = json!({});
        Budget::new(&config, "Hello")
            .unwrap()
            .apply_limit(&config, &mut default_body, Some(8192));
        assert_eq!(default_body["max_completion_tokens"], 8192);
        config.protocol = "anthropic".into();
        let limits = reported_limits(&json!({"max_input_tokens":128_000,"max_tokens":8192}), true);
        config.model_context_limit = limits.context_limit;
        config.model_output_limit = limits.output_limit;
        assert_eq!(budget(&config).0, 128_000);
        Budget::new(&config, "Hello")
            .unwrap()
            .apply(&config, &mut body);
        assert_eq!(body["max_tokens"], 8192);
        config.max_output_tokens = NonZeroU32::new(1024);
        assert_eq!(budget(&config).1, 1024);
        assert!(reported_limits(&json!({"max_tokens":4096}), false)
            .output_limit
            .is_none());
        assert!(reported_limits(&json!({"max_tokens":4096}), true)
            .context_limit
            .is_none());
    }
}
