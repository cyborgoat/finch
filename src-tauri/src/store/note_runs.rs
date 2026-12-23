//! One in-progress generation per recording and template. The job lock
//! serializes writers. Finishing the note clears its steps in Store::change.
use super::*;

pub struct Run<'a> {
    db: &'a Store,
    recording: &'a str,
    kind: &'a str,
}
impl<'a> Run<'a> {
    pub fn open(
        db: &'a Store,
        recording: &'a str,
        kind: &'a str,
        stamp: &[u8],
        config: &mut Config,
        resume: bool,
    ) -> Result<Self> {
        let mut conn = db.db.lock().unwrap();
        let tx = conn.transaction().map_err(err)?;
        let previous = tx.query_row(
            "SELECT context_limit,output_limit FROM note_runs WHERE recording=? AND kind=? AND stamp=?",
            params![recording,kind,stamp], |row| Ok((row.get::<_,Option<u32>>(0)?,row.get::<_,Option<u32>>(1)?))
        ).optional().map_err(err)?;
        if let Some((context, output)) = previous {
            // Discovery can be temporarily unavailable after a restart. Keep
            // partition boundaries stable, respecting smaller advertised caps.
            let cap = |old: Option<u32>, new: Option<std::num::NonZeroU32>| {
                old.and_then(std::num::NonZeroU32::new)
                    .into_iter()
                    .chain(new)
                    .min()
            };
            config.model_context_limit = cap(context, config.model_context_limit);
            config.model_output_limit = cap(output, config.model_output_limit);
        } else {
            // A job can be cancelled before discovery creates a run, and
            // older releases only persisted the validated recovery draft.
            if resume
                && tx
                    .query_row(
                        "SELECT EXISTS(SELECT 1 FROM note_runs WHERE recording=? AND kind=?)",
                        params![recording, kind],
                        |r| r.get::<_, bool>(0),
                    )
                    .map_err(err)?
            {
                return Err("The transcript, template or model settings changed. Generate a new note from Notes.".into());
            }
            if config.context_window == ContextWindow::Auto && config.model_context_limit.is_none()
            {
                config.model_context_limit = std::num::NonZeroU32::new(32768);
            }
            tx.execute(
                "DELETE FROM note_runs WHERE recording=? AND kind=?",
                params![recording, kind],
            )
            .map_err(err)?;
            tx.execute(
                "INSERT INTO note_runs VALUES(?,?,?,?,?)",
                params![
                    recording,
                    kind,
                    stamp,
                    config.model_context_limit.map(|n| n.get()),
                    config.model_output_limit.map(|n| n.get())
                ],
            )
            .map_err(err)?;
        }
        tx.commit().map_err(err)?;
        Ok(Self {
            db,
            recording,
            kind,
        })
    }
    pub fn findings(&self, note: &str) -> Result<String> {
        self.db
            .db
            .lock()
            .unwrap()
            .query_row(
                "SELECT findings FROM note_findings WHERE recording=? AND note=?",
                params![self.recording, note],
                |row| row.get(0),
            )
            .map_err(err)
    }
    pub fn read(&self, step: &str) -> Result<Option<String>> {
        self.db
            .db
            .lock()
            .unwrap()
            .query_row(
                "SELECT answer FROM note_steps WHERE recording=? AND kind=? AND step=?",
                params![self.recording, self.kind, step],
                |row| row.get(0),
            )
            .optional()
            .map_err(err)
    }
    pub fn save(&self, step: &str, answer: &str) -> Result<()> {
        self.db
            .db
            .lock()
            .unwrap()
            .execute(
                "INSERT OR REPLACE INTO note_steps VALUES(?,?,?,?)",
                params![self.recording, self.kind, step, answer],
            )
            .map_err(err)?;
        Ok(())
    }
}
