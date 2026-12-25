use crate::store::*;
use serde::{Deserialize, Deserializer};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};
use tauri::State;
use zeroize::Zeroizing;

fn validate(c: &Config) -> Result<()> {
    let url = reqwest::Url::parse(&c.url).map_err(err)?;
    if !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.host().is_none()
    {
        return Err("Enter a base URL without credentials or query parameters.".into());
    }
    if !matches!(url.scheme(), "https" | "http")
        || !c
            .url
            .split_once("://")
            .is_some_and(|(scheme, _)| scheme.eq_ignore_ascii_case(url.scheme()))
    {
        return Err("Enter a base URL starting with https:// or http://.".into());
    }
    if c.model.trim().is_empty() {
        return Err("Enter a model ID.".into());
    }
    Ok(())
}

// Most recently selected first. The first entry is the only active connection.
pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> std::result::Result<Vec<Config>, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Stored {
        Profiles(Vec<Config>),
        Legacy(Config),
    }
    Ok(match Stored::deserialize(d)? {
        Stored::Profiles(list) => list,
        Stored::Legacy(c) if c.model.is_empty() => vec![],
        Stored::Legacy(mut c) => {
            c.id = "legacy".into();
            c.name = match c.protocol.as_str() {
                "openai" => "OpenAI".into(),
                "openrouter" => "OpenRouter".into(),
                "anthropic" => "Anthropic".into(),
                _ => c.model.clone(),
            };
            if c.protocol != "anthropic" {
                c.protocol = "openai".into();
            }
            vec![c]
        }
    })
}

fn list<'a>(prefs: &'a mut Settings, kind: &str) -> Result<&'a mut Vec<Config>> {
    match kind {
        "speech" => Ok(&mut prefs.speech),
        "llm" => Ok(&mut prefs.llm),
        _ => Err("Unknown profile category.".into()),
    }
}

fn find(profiles: &[Config], id: &str) -> Result<usize> {
    profiles
        .iter()
        .position(|c| c.id == id)
        .ok_or("Profile no longer exists.".into())
}

// Derive credential access from the saved profile, never from client-supplied metadata.
pub fn prepare(prefs: &mut Settings, kind: &str, draft: &mut Config) -> Result<Option<Config>> {
    let profiles = list(prefs, kind)?;
    draft.url = draft.url.trim().trim_end_matches('/').into();
    draft.model = draft.model.trim().into();
    draft.name = draft.name.trim().into();
    if draft.protocol != "openai" && !(kind == "llm" && draft.protocol == "anthropic") {
        return Err("Unsupported API format.".into());
    }
    validate(draft)?;
    if draft.unverified_tls_url.as_deref() != Some(&draft.url)
        || !draft.url.to_ascii_lowercase().starts_with("https://")
    {
        draft.unverified_tls_url = None;
    }
    let old = if draft.id.is_empty() {
        draft.id = uid();
        None
    } else {
        Some(profiles[find(profiles, &draft.id)?].clone())
    };
    let same = old.as_ref().filter(|c| c.url == draft.url && c.keyed);
    draft.keyed = same.is_some();
    draft.credential = same.and_then(|c| c.credential.clone());
    Ok(old)
}

fn vault(kind: &str, c: &Config) -> Result<keyring::Entry> {
    // Older installs used the endpoint as the account until the first key rotation.
    let account = c.credential.as_deref().unwrap_or(&c.url);
    keyring::Entry::new("com.cyborgoat.finch", &format!("{kind}:{account}")).map_err(err)
}

pub type Secret = Arc<Zeroizing<String>>;

#[derive(Hash, PartialEq, Eq)]
struct KeyId {
    kind: String,
    profile: String,
    url: String,
    credential: Option<String>,
}

impl KeyId {
    fn new(kind: &str, c: &Config) -> Self {
        Self {
            kind: kind.into(),
            profile: c.id.clone(),
            url: c.url.clone(),
            credential: c.credential.clone(),
        }
    }
}

// Scoped to the open library. Only successful reads of saved keys are retained.
// Concurrent requests for the same key share one OS authorization prompt.
#[derive(Default)]
pub struct Credentials(Mutex<HashMap<KeyId, Secret>>);

impl Credentials {
    fn load(&self, id: KeyId, read: impl FnOnce() -> Result<String>) -> Result<Secret> {
        let mut keys = self.0.lock().unwrap();
        if let Some(key) = keys.get(&id) {
            return Ok(Arc::clone(key));
        }
        let key = Arc::new(Zeroizing::new(read()?));
        keys.insert(id, Arc::clone(&key));
        Ok(key)
    }

    pub fn secret(&self, kind: &str, c: &Config, input: Option<String>) -> Result<Secret> {
        validate(c)?;
        match input {
            Some(s) => Ok(Arc::new(Zeroizing::new(s.trim().into()))),
            None if c.keyed => self.load(KeyId::new(kind, c), || {
                vault(kind, c)?.get_password().map_err(err)
            }),
            None => Ok(Secret::default()),
        }
    }

    fn store(&self, kind: &str, c: &Config, value: &str) -> Result<()> {
        vault(kind, c)?.set_password(value).map_err(err)?;
        self.0
            .lock()
            .unwrap()
            .insert(KeyId::new(kind, c), Arc::new(Zeroizing::new(value.into())));
        Ok(())
    }

    fn forget(&self, kind: &str, c: &Config) -> Result<()> {
        let mut keys = self.0.lock().unwrap();
        keys.remove(&KeyId::new(kind, c));
        match vault(kind, c)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(err(e)),
        }
    }
}

fn save(db: &Store, kind: &str, mut config: Config, key: Option<String>) -> Result<Settings> {
    let mut retired = None;
    let mut created = false;
    let result = db.update_settings(|prefs| {
        let old = prepare(prefs, kind, &mut config)?;
        let profiles = list(prefs, kind)?;
        if config.name.is_empty() {
            return Err("Enter a profile name.".into());
        }
        if profiles
            .iter()
            .any(|p| p.id != config.id && p.name.to_lowercase() == config.name.to_lowercase())
        {
            return Err("Choose a different profile name.".into());
        }
        if old.as_ref().is_some_and(|p| p.keyed) && !config.keyed && key.is_none() {
            return Err("Enter a new key or remove the old key before changing endpoints.".into());
        }
        if let Some(value) = key.as_deref().map(str::trim) {
            config.keyed = !value.is_empty();
            config.credential = config.keyed.then(uid);
            if config.keyed {
                db.credentials.store(kind, &config, value)?;
                created = true;
            }
            retired = old.filter(|p| p.keyed);
        }
        if let Some(saved) = profiles.iter_mut().find(|p| p.id == config.id) {
            *saved = config.clone();
        } else {
            profiles.insert(0, config.clone());
        }
        Ok(())
    });
    // A failed database write must leave the previous credential usable.
    if result.is_err() && created {
        db.credentials.forget(kind, &config)?;
    }
    let prefs = result?;
    if let Some(old) = retired {
        db.credentials.forget(kind, &old)?;
    }
    Ok(prefs)
}

#[tauri::command]
pub async fn save_config(
    db: State<'_, Store>,
    kind: String,
    config: Config,
    key: Option<String>,
) -> Result<Settings> {
    save(&db, &kind, config, key)
}

fn change_profile(db: &Store, kind: &str, id: &str, delete: bool) -> Result<Settings> {
    let mut retired = None;
    let prefs = db.update_settings(|prefs| {
        let profiles = list(prefs, kind)?;
        let selected = profiles.remove(find(profiles, id)?);
        if !delete {
            profiles.insert(0, selected);
        } else if selected.keyed {
            retired = Some(selected);
        }
        Ok(())
    })?;
    if let Some(old) = retired {
        db.credentials.forget(kind, &old)?;
    }
    Ok(prefs)
}

#[tauri::command]
pub async fn select_profile(db: State<'_, Store>, kind: String, id: String) -> Result<Settings> {
    change_profile(&db, &kind, &id, false)
}

#[tauri::command]
pub async fn delete_profile(db: State<'_, Store>, kind: String, id: String) -> Result<Settings> {
    change_profile(&db, &kind, &id, true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn profile(name: &str) -> Config {
        Config {
            name: name.into(),
            protocol: "openai".into(),
            url: "https://example.com/v1/".into(),
            model: "example".into(),
            ..Default::default()
        }
    }

    #[test]
    fn authorized_keys_are_reused_only_for_the_same_saved_credential() {
        let keys = Credentials::default();
        let mut c = profile("work");
        c.keyed = true;
        c.id = "one".into();
        let id = || KeyId::new("llm", &c);
        assert!(keys.load(id(), || Err("denied".into())).is_err());
        let first = keys.load(id(), || Ok("stored".into())).unwrap();
        let draft = keys.secret("llm", &c, Some("test".into())).unwrap();
        assert_eq!(draft.as_str(), "test");
        let second = keys
            .load(id(), || panic!("unnecessary vault read"))
            .unwrap();
        assert!(Arc::ptr_eq(&first, &second));
        for other in [
            KeyId::new("speech", &c),
            KeyId {
                profile: "two".into(),
                ..id()
            },
            KeyId {
                url: "https://other.example".into(),
                ..id()
            },
            KeyId {
                credential: Some("new".into()),
                ..id()
            },
        ] {
            assert!(keys.load(other, || Err("not cached".into())).is_err());
        }
        assert!(Credentials::default()
            .load(id(), || Err("new session".into()))
            .is_err());
    }

    #[test]
    fn legacy_connections_keep_their_credential_address_and_format() {
        let mut raw = serde_json::to_value(Settings::default()).unwrap();
        raw["speech"] = json!({"provider":"custom","url":"https://example.com/v1",
            "model":"speech","keyed":true,"format":"verbose_json"});
        raw["llm"] = json!({"provider":"anthropic","url":"https://api.anthropic.com",
            "model":"claude","keyed":true});
        let p: Settings = serde_json::from_value(raw.clone()).unwrap();
        assert_eq!(p.speech[0].protocol, "openai");
        assert_eq!(p.speech[0].format, "verbose_json");
        assert_eq!(p.llm[0].protocol, "anthropic");
        assert_eq!(p.llm[0].context_window, ContextWindow::Auto);
        assert_eq!(p.llm[0].thinking_effort, ThinkingEffort::Auto);
        assert_eq!(p.llm[0].max_output_tokens, None);
        assert_eq!(p.llm[0].spelling_timeout_minutes, None);
        assert!(!p.llm[0].legacy_max_tokens);
        assert!(p.llm[0].keyed && p.llm[0].credential.is_none());
        raw["speech"] = json!({"provider":"","model":"","url":"","keyed":false});
        assert!(serde_json::from_value::<Settings>(raw)
            .unwrap()
            .speech
            .is_empty());
    }

    #[test]
    fn saved_profiles_switch_independently_and_delete_with_fallback() {
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().to_owned()).unwrap();
        let first = save(&db, "llm", profile("Home"), None)
            .unwrap()
            .llm
            .remove(0);
        save(&db, "speech", profile("Home"), None).unwrap();
        let second = save(&db, "llm", profile("Work"), None)
            .unwrap()
            .llm
            .remove(0);
        assert_ne!(first.id, second.id);
        let mut inactive = first.clone();
        inactive.model = "different-model".into();
        inactive.context_window = ContextWindow::K128;
        inactive.thinking_effort = ThinkingEffort::Medium;
        inactive.max_output_tokens = std::num::NonZeroU32::new(8192);
        inactive.spelling_timeout_minutes = std::num::NonZeroU16::new(5);
        inactive.legacy_max_tokens = true;
        let updated = save(&db, "llm", inactive, None).unwrap();
        assert_eq!(updated.llm[0].max_output_tokens, None);
        assert_eq!(updated.llm[0].id, second.id);
        assert_eq!(updated.llm[1].model, "different-model");
        assert!(save(&db, "llm", profile(" work "), None).is_err());
        change_profile(&db, "llm", &first.id, false).unwrap();
        let mut edited = db.settings().unwrap().llm.remove(0);
        assert_eq!(edited.context_window, ContextWindow::K128);
        assert_eq!(edited.thinking_effort, ThinkingEffort::Medium);
        assert_eq!(edited.max_output_tokens.unwrap().get(), 8192);
        assert_eq!(edited.spelling_timeout_minutes.unwrap().get(), 5);
        assert!(edited.legacy_max_tokens);
        assert_eq!(edited.id, first.id);
        edited.name = "Personal".into();
        let saved = save(&db, "llm", edited, None).unwrap();
        assert_eq!(saved.llm.len(), 2);
        assert_eq!(saved.llm[0].name, "Personal");
        let p = change_profile(&db, "llm", &first.id, true).unwrap();
        assert_eq!(p.llm[0].id, second.id);
        assert!(change_profile(&db, "llm", &first.id, false).is_err());
        let p = change_profile(&db, "llm", &second.id, true).unwrap();
        assert!(p.llm.is_empty());
        assert_eq!(p.speech[0].name, "Home");
    }

    #[test]
    fn tls_exception_is_scoped_to_the_saved_profile_and_url() {
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().to_owned()).unwrap();
        let mut work = profile("Work");
        work.unverified_tls_url = Some("https://example.com/v1".into());
        save(&db, "llm", work, None).unwrap();
        save(&db, "llm", profile("Home"), None).unwrap();
        let mut prefs = db.settings().unwrap();
        assert!(prefs.llm[0].unverified_tls_url.is_none());
        let mut work = prefs.llm.remove(1);
        assert_eq!(work.unverified_tls_url.as_ref(), Some(&work.url));
        work.url = "https://other.example.com/v1".into();
        let updated = save(&db, "llm", work, None).unwrap();
        assert!(updated.llm[1].unverified_tls_url.is_none());
    }

    #[test]
    fn internal_http_requires_an_explicit_scheme_and_keeps_url_guards() {
        for url in [
            "http://inference.internal:8080/v1",
            "http://192.168.1.10/v1",
            "http://[fd00::1]:8000/v1",
            "http://localhost:11434/v1",
        ] {
            let mut config = profile("Internal");
            config.url = url.into();
            assert!(validate(&config).is_ok(), "{url}");
        }
        for url in [
            "ftp://inference.internal",
            "http:inference.internal",
            "http://user:secret@inference.internal",
            "http://inference.internal?key=secret",
            "http://inference.internal/#fragment",
        ] {
            let mut config = profile("Invalid");
            config.url = url.into();
            assert!(validate(&config).is_err(), "{url}");
        }
    }

    #[test]
    fn credential_lookup_requires_matching_category_id_and_url() {
        let mut prefs = Settings::default();
        for id in ["one", "two"] {
            prefs.llm.push(Config {
                id: id.into(),
                keyed: true,
                credential: Some(id.into()),
                url: "https://example.com/v1".into(),
                ..profile(id)
            });
        }
        let mut draft = prefs.llm[0].clone();
        draft.credential = Some("two".into());
        prepare(&mut prefs, "llm", &mut draft).unwrap();
        assert_eq!(draft.credential.as_deref(), Some("one"));
        assert!(prepare(&mut prefs, "speech", &mut draft).is_err());
        let mut http = prefs.llm[0].clone();
        http.url = "http://example.com/v1".into();
        prepare(&mut prefs, "llm", &mut http).unwrap();
        assert!(!http.keyed && http.credential.is_none());
        draft.url.push_str("/other");
        prepare(&mut prefs, "llm", &mut draft).unwrap();
        assert!(!draft.keyed && draft.credential.is_none());
        let mut new = prefs.llm[0].clone();
        new.id.clear();
        prepare(&mut prefs, "llm", &mut new).unwrap();
        assert!(!new.keyed && new.credential.is_none());
    }
}
