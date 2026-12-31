use super::*;

pub(in crate::providers::chat) struct ToolContext<'a> {
    pub question: &'a str,
    pub history: &'a [Turn],
    pub spelling: bool,
    pub wants_spelling: bool,
    pub can_correct: bool,
    pub transcript: bool,
    pub notes: bool,
    pub overview: bool,
    pub note_task: bool,
    pub note_lookup: bool,
    pub time_lookup: bool,
    pub speaker_lookup: bool,
    pub literal_lookup: bool,
    pub source_request: bool,
    pub required: Option<&'static str>,
}

impl<'a> ToolContext<'a> {
    pub fn new(question: &'a str, history: &'a [Turn], meta: &Value, can_correct: bool) -> Self {
        // The memory route supplies a scope key. A prepared library instead
        // exposes counts for sources already filtered by the caller.
        let transcript = meta["scope"] != "notes" && meta["segments"] != 0;
        let notes =
            meta["scope"] != "transcript" && !(meta["notes"] == 0 && meta["side_notes"] == 0);
        let spelling = meta["spelling"] == true;
        let lower = question.to_lowercase();
        let has = |terms: &[&str]| terms.iter().any(|t| lower.contains(t));
        let note_lookup = !transcript || has(&["note", "annotation", "笔记", "旁注", "批注"]);
        let note_task = meta["new_note"] == true
            || has(&[
                "write ",
                "draft ",
                "create ",
                "rewrite",
                "edit ",
                "update ",
                "turn this into",
                "add a ",
                "make a note",
                "save ",
                "写一",
                "改写",
                "修改",
                "创建",
                "生成笔记",
                "做笔记",
                "记下来",
                "加到",
                "新建",
            ]);
        let time_lookup = has(&[
            ":",
            "timestamp",
            "minute",
            "second",
            "timeline",
            "start of",
            "end of",
            "时间点",
            "时间戳",
            "分钟",
            "秒",
            "开头",
            "结尾",
        ]);
        let speaker_lookup = has(&[
            "speaker",
            "who ",
            "said",
            "spoke",
            "speak",
            "talk time",
            "谁",
            "发言",
            "说话人",
        ]);
        let literal_lookup = has(&[
            "count",
            "number of",
            "mentions",
            "mentioned",
            "how often",
            "occurrence",
            "quote",
            "exact",
            "verbatim",
            "次数",
            "几次",
            "多少次",
            "原话",
            "引用",
            "提到",
        ]);
        // A capability question or rewrite can refer to a recording without
        // requesting a new recording fact. Keep retrieval optional there.
        let conversational = has(&[
            "what can you do",
            "how do i ",
            "how can i ",
            "your last answer",
            "your previous answer",
            "你能做什么",
            "你可以做什么",
            "你可以帮我做什么",
            "刚才的回答",
        ]);
        let source_request = !conversational
            && has(&[
                "recording",
                "transcript",
                "meeting",
                "who said",
                "when did",
                "what did",
                "what was said",
                "where did",
                "compare ",
                "look up ",
                "find ",
                "search ",
                "录音",
                "转写",
                "会议",
                "谁说",
                "提到",
                "查找",
                "对比",
            ]);
        let intent = if spelling {
            targeted::Intent::Requested
        } else {
            targeted::intent(question)
        };
        let can_correct = can_correct
            && transcript
            && intent != targeted::Intent::Excluded
            && (intent == targeted::Intent::Requested || (!conversational && !note_task));
        let wants_spelling = can_correct && intent == targeted::Intent::Requested;
        let required = if wants_spelling {
            None
        } else {
            exact(question).filter(|name| *name != "speaker_statistics" || transcript)
        };
        Self {
            question,
            history,
            spelling,
            wants_spelling,
            can_correct,
            note_task,
            note_lookup,
            time_lookup,
            speaker_lookup,
            literal_lookup,
            source_request,
            transcript,
            notes,
            overview: agent::overview(&lower),
            required,
        }
    }
}

impl ToolContext<'_> {
    // Start with general retrieval and capabilities suggested by the task.
    // The second round can follow leads across any source inside the scope.
    pub(super) fn relevant(&self, kind: Evidence) -> bool {
        match kind {
            Evidence::Overview => true,
            Evidence::MultiTerm => {
                let q = self.question.to_ascii_lowercase();
                [
                    " and ", " or ", ",", "、", "，", "和", "与", "以及", "compare ", "对比",
                ]
                .iter()
                .any(|s| q.contains(s))
            }
            Evidence::NoteOrCatalog => self.note_lookup || self.note_task,
            Evidence::Timeline => self.time_lookup,
            Evidence::Speaker => self.speaker_lookup,
            Evidence::Literal | Evidence::Verbatim => self.literal_lookup,
        }
    }
}

fn exact(q: &str) -> Option<&'static str> {
    let q = q.to_lowercase();
    let has = |words: &[&str]| words.iter().any(|w| q.contains(w));
    if (q.contains("how long did") && has(&[" speak", " talk"]))
        || has(&[
            "who spoke the most",
            "who talked the most",
            "speaking time",
            "talk time",
            "how many speakers",
            "speaker statistics",
            "发言时长",
            "说了多久",
            "谁说得最多",
            "谁说的最多",
            "几位说话人",
        ])
    {
        Some("speaker_statistics")
    } else if has(&[
        "how many times",
        "count occurrences",
        "count the occurrences",
        "number of occurrences",
        "出现几次",
        "出现了几次",
        "出现了多少次",
        "说了几次",
        "提到几次",
        "提到了几次",
        "提到多少次",
        "提到了多少次",
        "提及了几次",
        "多少次提到",
    ]) {
        Some("count_occurrences")
    } else if has(&[
        "quote ",
        "quotes ",
        "exact wording",
        "verbatim",
        "exact words",
        "原话",
        "逐字引用",
        "原文",
    ]) {
        Some("find_quotes")
    } else {
        None
    }
}
