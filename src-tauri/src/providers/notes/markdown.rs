//! Normalize newly generated model output only. Never run on user edits,
//! saved notes, or exports. Leave inline Markdown and literal blocks alone.

fn unmark(mut text: &str) -> &str {
    while let Some(rest) = text
        .strip_prefix("[!]")
        .or_else(|| text.strip_prefix(r"\[!]"))
        .or_else(|| text.strip_prefix(r"\[!\]"))
    {
        if !rest.is_empty() && !rest.starts_with(char::is_whitespace) {
            break;
        }
        text = rest.trim_start();
    }
    text
}

fn clean_line(line: &str, tasks: bool) -> String {
    let text = line.trim_start();
    let indent = &line[..line.len() - text.len()];
    let text = unmark(text);
    let (bullet, rest) = match text.strip_prefix(['-', '*', '+']) {
        Some(after) if after.starts_with(char::is_whitespace) => {
            let rest = after.trim_start();
            (&text[..text.len() - rest.len()], unmark(rest))
        }
        _ => ("", text),
    };
    for check in ["[ ]", "[x]", "[X]"] {
        if let Some(after) = rest
            .strip_prefix(check)
            .filter(|s| s.starts_with(char::is_whitespace))
        {
            let task = unmark(after.trim_start());
            if task.is_empty() {
                return String::new();
            }
            if tasks {
                let state = if check == "[ ]" { " " } else { "x" };
                return format!("{indent}- [{state}] {task}");
            }
            if task != after.trim_start() {
                return format!("{indent}{bullet}{check} {task}");
            }
        }
    }
    if rest.is_empty() && !text.is_empty() {
        return String::new();
    }
    format!("{indent}{bullet}{rest}")
}

pub(super) fn findings(text: &str) -> String {
    text.lines()
        .map(|s| clean_line(s, false))
        .collect::<Vec<_>>()
        .join("\n")
}

fn unwrap_markdown(text: &str) -> &str {
    let text = text.trim();
    let Some((start, body)) = text.split_once('\n') else {
        return text;
    };
    if matches!(start.trim_end(), "```markdown" | "```md") {
        if let Some(inner) = body.strip_suffix("\n```") {
            if !inner
                .lines()
                .any(|line| line.trim_start().starts_with("```"))
            {
                return inner.trim();
            }
        }
    }
    text
}

pub(super) fn normalize(text: &str, kind: &str) -> String {
    let tasks = kind == "action_items";
    let mut lines = Vec::<String>::new();
    let mut fence: Option<(char, usize)> = None;
    let mut last_heading = false;
    let mut math = false;
    let mut flatten_tasks = false;
    for line in unwrap_markdown(text).lines() {
        let trimmed = line.trim_start();
        if fence.is_none() && trimmed.trim_end() == "$$" {
            math = !math;
            lines.push(line.into());
            last_heading = false;
            continue;
        }
        if math {
            lines.push(line.into());
            continue;
        }
        if let Some((c, size)) = fence {
            let after = trimmed.trim_start_matches(c);
            if trimmed.len() - after.len() >= size && after.trim().is_empty() {
                fence = None;
            }
            lines.push(line.into());
            continue;
        }
        let literal = line.starts_with("    ") || line.starts_with('\t');
        if !literal {
            if let Some(c @ ('`' | '~')) = trimmed.chars().next() {
                let size = trimmed.len() - trimmed.trim_start_matches(c).len();
                if size >= 3 {
                    fence = Some((c, size));
                }
            }
        }
        if literal || fence.is_some() || trimmed.starts_with('|') {
            if last_heading {
                lines.push(String::new());
            }
            lines.push(line.into());
            last_heading = false;
            continue;
        }
        let mut line = clean_line(line, tasks);
        if tasks
            && matches!(line.trim(), "## Tasks" | "## 任务" | "## 待办事项")
            && lines
                .iter()
                .rev()
                .find(|s| !s.trim().is_empty())
                .is_some_and(|s| matches!(s.trim(), "# Action Items" | "# 行动事项" | "# 待办事项"))
        {
            flatten_tasks = true;
            continue;
        }
        if line.starts_with("# ") || line.starts_with("## ") {
            flatten_tasks = false;
        } else if flatten_tasks && line.starts_with("### ") {
            line.remove(0);
        }
        if line.trim().is_empty() && lines.last().is_some_and(|s| s.trim().is_empty()) {
            continue;
        }
        let rest = line.trim_start_matches('#');
        let heading =
            (1..=6).contains(&(line.len() - rest.len())) && rest.starts_with(char::is_whitespace);
        if (heading || last_heading)
            && !line.trim().is_empty()
            && lines.last().is_some_and(|l| !l.trim().is_empty())
        {
            lines.push(String::new());
        }
        last_heading = heading;
        lines.push(line);
    }
    lines.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cleans_workshop_checklists_without_translating_or_removing_content() {
        let raw = "TITLE: Workshop follow-up\n# Action Items\n\n## Tasks\n\n### Flow Control and Readiness Game\n* [ ] \\[!] Coordinate flow control.\n* [ ] [!] Set an 8-minute timer. — Owner: Class teacher";
        let result = normalize(raw, "action_items");
        let note = super::super::parse_note(&result, "mock", "zh").unwrap();
        assert_eq!(note.body, "# Action Items\n\n## Flow Control and Readiness Game\n\n- [ ] Coordinate flow control.\n- [ ] Set an 8-minute timer. — Owner: Class teacher");
        assert_eq!(
            normalize(
                "```markdown\n# 行动事项\n## 任务\n+ [ ] \\[!\\] 整理反馈\n```",
                "action_items"
            ),
            "# 行动事项\n\n- [ ] 整理反馈"
        );
        assert_eq!(
            findings("[!] Mei owns launch\n- \\[!] 已取消"),
            "Mei owns launch\n- 已取消"
        );
    }

    #[test]
    fn preserves_literal_markdown() {
        let raw = "# Reference\n\n[!](url) and `[!]` and $a [!] b$\n> [!NOTE]\n\n$$\n[!] x\n$$\n\n| A | B |\n|---|---|\n| [!] | 2 |\n\n```text\n# Example\n* [ ] [!] sample\n```\n\n    [!] sample\n\n~~~\n[!] keep\n~~~";
        assert_eq!(normalize(raw, "action_items"), raw);
    }
}
