//! What bridge.sh reports, and what the user may approve from it.

use std::{
    collections::{HashMap, HashSet},
    io::{self, BufRead},
};

use serde_json::{Value, json};

/// One record from bridge.sh; the format is described at the top of that file.
pub type Record = Vec<String>;

/// Reads the next record, or `None` when the stream ends.
pub fn read_record(input: &mut impl BufRead) -> io::Result<Option<Record>> {
    let bad = || io::Error::new(io::ErrorKind::InvalidData, "malformed engine output");
    let Some(count) = read_field(input)? else { return Ok(None) };
    let count: usize = count.parse().map_err(|_| bad())?;
    if !(1..=16).contains(&count) {
        return Err(bad());
    }
    (0..count).map(|_| read_field(input)?.ok_or_else(bad)).collect::<io::Result<_>>().map(Some)
}

fn read_field(input: &mut impl BufRead) -> io::Result<Option<String>> {
    let mut bytes = Vec::new();
    input.read_until(0, &mut bytes)?;
    if bytes.pop() != Some(0) {
        return Ok(None);
    }
    Ok(Some(String::from_utf8_lossy(&bytes).into_owned()))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Module {
    Clean,
    Purge,
    Installer,
    Uninstall,
}

impl Module {
    pub fn parse(name: &str) -> Option<Self> {
        Some(match name {
            "clean" => Self::Clean,
            "purge" => Self::Purge,
            "installer" => Self::Installer,
            "uninstall" => Self::Uninstall,
            _ => return None,
        })
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::Clean => "clean",
            Self::Purge => "purge",
            Self::Installer => "installer",
            Self::Uninstall => "uninstall",
        }
    }

    /// Clean and purge delete at once; the other two go through the Trash.
    fn is_permanent(self) -> bool {
        matches!(self, Self::Clean | Self::Purge)
    }
}

#[derive(Clone, Debug)]
struct Item {
    path: String,
    identity: String,
    bytes: Option<u64>,
    section: String,
    label: String,
    selected: bool,
    deletable: bool,
}

impl Item {
    fn from_record(record: &Record) -> Option<Self> {
        let [tag, kind, path, identity, bytes, known, section, label, selected] = record.as_slice() else { return None };
        // The engine refuses control characters, and the approved list relies on that.
        let safe = path.starts_with('/') && !path.contains(char::is_control) && !path.contains('\u{fffd}');
        (tag == "R").then(|| Self {
            path: path.clone(),
            identity: identity.clone(),
            bytes: if known == "true" { bytes.parse().ok() } else { None },
            section: section.clone(),
            label: label.clone(),
            selected: selected == "true",
            deletable: kind == "delete" && safe && identity.starts_with("inode:"),
        })
    }
}

/// A finished scan. It can be applied once.
#[derive(Debug)]
pub struct Plan {
    pub module: Module,
    pub target: Option<String>,
    scan_id: String,
    items: Vec<Item>,
    notes: Vec<Value>,
    complete: bool,
}

impl Plan {
    pub fn new(module: Module, target: Option<String>, scan_id: String, records: &[Record]) -> Self {
        Self {
            module,
            target,
            scan_id,
            items: collapse(records.iter().filter_map(Item::from_record).collect()),
            notes: notes(records),
            complete: end_status(records) == Some("0"),
        }
    }

    pub fn contains_path(&self, path: &str) -> bool {
        self.items.iter().any(|item| item.path == path)
    }

    pub fn matches(&self, scan_id: &str) -> bool {
        self.scan_id == scan_id
    }

    pub fn to_json(&self, home: &str) -> Value {
        let items: Vec<Value> = self
            .items
            .iter()
            .enumerate()
            .map(|(id, item)| {
                json!({
                    "id": id, "path": item.path, "displayPath": tilde(&item.path, home), "bytes": item.bytes,
                    "category": item.section, "label": label(item), "risk": risk(self.module, item, home),
                    "deletable": item.deletable, "selected": item.selected && item.deletable,
                    "deletionMode": if self.module.is_permanent() { "permanent" } else { "trash" },
                })
            })
            .collect();
        json!({ "schemaVersion": 1, "scanId": self.scan_id, "complete": self.complete, "notes": self.notes, "items": items })
    }

    /// The approved list for bridge.sh. Any unknown or locked ID rejects the
    /// whole request.
    pub fn approve(&self, ids: &[usize]) -> Result<Vec<u8>, String> {
        if ids.is_empty() {
            return Err("nothing_selected".into());
        }
        let mut list = Vec::new();
        for id in ids {
            let item = self.items.get(*id).filter(|item| item.deletable).ok_or("invalid_selection")?;
            list.extend(approval(&item.identity, &item.path));
        }
        Ok(list)
    }

    pub fn report(&self, ids: &[usize], records: &[Record], home: &str) -> Value {
        let chosen: Vec<(&str, Option<u64>)> =
            ids.iter().filter_map(|id| self.items.get(*id)).map(|item| (item.path.as_str(), item.bytes)).collect();
        report(&chosen, records, home, self.module.is_permanent())
    }
}

pub fn approval(identity: &str, path: &str) -> Vec<u8> {
    format!("{identity}\0{path}\0").into_bytes()
}

/// Compares what was approved with what happened. An item the engine did not
/// mention is reported as kept, never as removed.
pub fn report(chosen: &[(&str, Option<u64>)], records: &[Record], home: &str, permanent: bool) -> Value {
    let removed: HashSet<&str> = records.iter().filter(|r| r[0] == "D").filter_map(|r| r.get(1)).map(String::as_str).collect();
    let reasons: HashMap<&str, &str> = records
        .iter()
        .filter_map(|r| match r.as_slice() {
            [tag, path, reason] if tag == "S" => Some((path.as_str(), reason.as_str())),
            _ => None,
        })
        .collect();
    let (gone, kept): (Vec<_>, Vec<_>) = chosen.iter().partition(|(path, _)| removed.contains(path));
    let kept: Vec<Value> = kept
        .iter()
        .map(|(path, _)| json!({ "displayPath": tilde(path, home), "reason": reasons.get(path).unwrap_or(&"not_offered") }))
        .collect();
    json!({
        "removed": gone.len(),
        "removedBytes": gone.iter().filter_map(|(_, bytes)| *bytes).sum::<u64>(),
        "hasUnknownSize": gone.iter().any(|(_, bytes)| bytes.is_none()),
        "permanent": permanent, "kept": kept, "notes": notes(records),
        "complete": end_status(records) == Some("0"),
    })
}

fn end_status(records: &[Record]) -> Option<&str> {
    records.last().filter(|r| r[0] == "E").and_then(|r| r.get(1)).map(String::as_str)
}

fn notes(records: &[Record]) -> Vec<Value> {
    let mut seen = HashSet::new();
    records
        .iter()
        .filter(|r| r[0] == "N" && r.len() == 3 && seen.insert(*r))
        .map(|r| json!({ "code": r[1], "text": r[2] }))
        .collect()
}

/// Keeps one row per path and drops rows inside a deletable folder: removing
/// the folder removes them too, so offering both would be misleading.
fn collapse(items: Vec<Item>) -> Vec<Item> {
    let mut index: HashMap<String, usize> = HashMap::new();
    let mut unique: Vec<Item> = Vec::new();
    for item in items {
        match index.get(&item.path) {
            Some(&at) => {
                if item.deletable && !unique[at].deletable {
                    unique[at] = item;
                }
            }
            None => {
                index.insert(item.path.clone(), unique.len());
                unique.push(item);
            }
        }
    }
    let folders: HashSet<String> = unique.iter().filter(|i| i.deletable).map(|i| i.path.clone()).collect();
    unique.retain(|item| {
        let mut parent = item.path.as_str();
        while let Some((above, _)) = parent.rsplit_once('/') {
            if folders.contains(above) {
                return false;
            }
            parent = above;
        }
        true
    });
    unique
}

fn label(item: &Item) -> &str {
    if item.label.is_empty() { item.path.rsplit('/').next().unwrap_or(&item.path) } else { &item.label }
}

fn risk(module: Module, item: &Item, home: &str) -> &'static str {
    let in_trash = item.path.starts_with(&format!("{home}/.Trash/"));
    match module {
        Module::Clean if in_trash => "medium",
        Module::Clean => match item.section.as_str() {
            "App leftovers" | "Device backups & firmware" | "Virtualization" => "medium",
            _ => "low",
        },
        Module::Purge => "low",
        Module::Installer => "medium",
        Module::Uninstall if item.section == "data" => "medium",
        Module::Uninstall => "low",
    }
}

pub fn tilde(path: &str, home: &str) -> String {
    match path.strip_prefix(home) {
        Some(rest) if rest.is_empty() || rest.starts_with('/') => format!("~{rest}"),
        _ => path.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HOME: &str = "/Users/me";

    fn row(kind: &str, path: &str, bytes: &str, section: &str) -> Record {
        ["R", kind, path, "inode:1:2", bytes, "true", section, "", "true"].map(String::from).to_vec()
    }
    fn record<const N: usize>(fields: [&str; N]) -> Record {
        fields.map(String::from).to_vec()
    }
    fn plan(records: &[Record]) -> Plan {
        Plan::new(Module::Clean, None, "s1".into(), records)
    }

    #[test]
    fn reads_records_and_rejects_broken_output() {
        let mut input = &b"2\0D\0/a b\nc\x002\0E\x000\0"[..];
        assert_eq!(read_record(&mut input).unwrap().unwrap(), ["D", "/a b\nc"]);
        assert_eq!(read_record(&mut input).unwrap().unwrap(), ["E", "0"]);
        assert!(read_record(&mut input).unwrap().is_none());
        assert!(read_record(&mut &b"3\0D\0/a\0"[..]).is_err());
        assert!(read_record(&mut &b"hello\0"[..]).is_err());
    }

    #[test]
    fn hides_rows_inside_a_deletable_folder_only() {
        let plan = plan(&[
            row("delete", "/Users/me/Library/Caches/Yarn/v6", "10", "Developer tools"),
            row("delete", "/Users/me/Library/Caches/Yarn", "20", "User essentials"),
            row("delete", "/Users/me/Library/Caches/Yarn-other", "5", "User essentials"),
            row("review", "/Library/Caches/x", "1", "System"),
            row("delete", "/Library/Caches/x/y", "1", "System"),
            row("review", "/Users/me/twice", "1", "a"),
            row("delete", "/Users/me/twice", "1", "a"),
            record(["E", "0"]),
        ]);
        let paths: Vec<&str> = plan.items.iter().map(|i| i.path.as_str()).collect();
        assert_eq!(paths, ["/Users/me/Library/Caches/Yarn", "/Users/me/Library/Caches/Yarn-other", "/Library/Caches/x", "/Library/Caches/x/y", "/Users/me/twice"]);
        assert!(plan.items[4].deletable && plan.complete);
    }

    #[test]
    fn approves_only_known_deletable_items() {
        let plan = plan(&[row("delete", "/Users/me/a", "1", "x"), row("review", "/Library/b", "1", "x"), row("delete", "/Users/me/c\nd", "1", "x")]);
        assert_eq!(plan.approve(&[0]).unwrap(), b"inode:1:2\0/Users/me/a\0");
        for bad in [&[1][..], &[2], &[0, 9], &[]] {
            assert!(plan.approve(bad).is_err(), "{bad:?}");
        }
        assert!(plan.matches("s1") && !plan.matches("s2"));
        assert!(!plan.complete, "a scan without an end record is partial");
    }

    #[test]
    fn report_counts_only_confirmed_removals() {
        let plan = plan(&[row("delete", "/Users/me/a", "100", "x"), row("delete", "/Users/me/b", "10", "x"), row("delete", "/Users/me/c", "1", "x")]);
        let report = plan.report(&[0, 1, 2], &[record(["D", "/Users/me/a"]), record(["D", "/elsewhere"]), record(["S", "/Users/me/b", "changed"]), record(["E", "0"])], HOME);
        assert_eq!(report["removed"], 1);
        assert_eq!(report["removedBytes"], 100);
        assert_eq!(report["kept"], json!([{ "displayPath": "~/b", "reason": "changed" }, { "displayPath": "~/c", "reason": "not_offered" }]));
        assert_eq!(report["complete"], true);
    }

    #[test]
    fn trash_and_leftovers_need_a_second_look() {
        let plan = plan(&[row("delete", "/Users/me/.Trash/old", "1", "User essentials"), row("delete", "/Users/me/cache", "1", "Browsers")]);
        let value = plan.to_json(HOME);
        assert_eq!(value["items"][0]["risk"], "medium");
        assert_eq!(value["items"][0]["displayPath"], "~/.Trash/old");
        assert_eq!(value["items"][1]["risk"], "low");
        assert_eq!(tilde("/Users/meow/x", HOME), "/Users/meow/x");
    }
}
