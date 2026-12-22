use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ResourceKind {
    File,
    Folder,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SpaceResourceRef {
    pub space_id: String,
    pub path: String,
    pub kind: ResourceKind,
}

#[allow(dead_code)]
#[derive(Deserialize)]
struct Fixture {
    name: String,
    uri: String,
    valid: bool,
    #[serde(rename = "spaceId")]
    space_id: Option<String>,
    path: Option<String>,
    kind: Option<String>,
}

fn valid_space_id(value: &str) -> bool {
    value.len() == 26
        && value.bytes().all(|byte| {
            byte.is_ascii_digit() || (b'A'..=b'Z').contains(&byte) && !b"ILOU".contains(&byte)
        })
}

fn decode_segment(value: &str) -> Option<String> {
    let bytes = value.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            let high = *bytes.get(index + 1)?;
            let low = *bytes.get(index + 2)?;
            decoded.push((hex_value(high)? << 4) | hex_value(low)?);
            index += 3;
        } else {
            if !(bytes[index].is_ascii_alphanumeric() || b"-._~".contains(&bytes[index])) {
                return None;
            }
            decoded.push(bytes[index]);
            index += 1;
        }
    }
    let segment = String::from_utf8(decoded).ok()?;
    if segment.is_empty()
        || segment == "."
        || segment == ".."
        || segment
            .chars()
            .any(|ch| ch == '/' || ch == '\\' || ch.is_control())
    {
        return None;
    }
    Some(segment)
}

fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

/// Windows 盘符形式（`C:/...` 与 `C:foo`）不属于仓库相对路径，
/// 与 TS 侧保持同一口径：解析与构建都必须拒绝。
fn is_windows_drive_prefix(segment: &str) -> bool {
    let bytes = segment.as_bytes();
    bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
}

pub fn parse_space_resource_uri(uri: &str) -> Option<SpaceResourceRef> {
    let body = uri.strip_prefix("gitnote://space/")?;
    let (resource, query) = body.split_once('?')?;
    if query.contains('&') || query.contains('#') || uri.contains('#') {
        return None;
    }
    let kind = match query.strip_prefix("kind=")? {
        "file" => ResourceKind::File,
        "folder" => ResourceKind::Folder,
        _ => return None,
    };
    let (space_id, encoded_path) = resource.split_once('/')?;
    if !valid_space_id(space_id) || encoded_path.is_empty() {
        return None;
    }
    let segments = encoded_path
        .split('/')
        .map(decode_segment)
        .collect::<Option<Vec<_>>>()?;
    if segments
        .first()
        .is_some_and(|segment| is_windows_drive_prefix(segment))
    {
        return None;
    }
    Some(SpaceResourceRef {
        space_id: space_id.to_string(),
        path: segments.join("/"),
        kind,
    })
}

#[allow(dead_code)]
pub fn build_space_resource_uri(resource: &SpaceResourceRef) -> Option<String> {
    if !valid_space_id(&resource.space_id) || resource.path.is_empty() {
        return None;
    }
    let segments = resource.path.split('/').collect::<Vec<_>>();
    if segments.iter().any(|segment| {
        segment.is_empty()
            || *segment == "."
            || *segment == ".."
            || segment.chars().any(|ch| ch == '\\' || ch.is_control())
    }) || segments
        .first()
        .is_some_and(|segment| is_windows_drive_prefix(segment))
    {
        return None;
    }
    let path = segments
        .iter()
        .map(|segment| {
            segment
                .as_bytes()
                .iter()
                .map(|byte| {
                    if byte.is_ascii_alphanumeric() || b"-._~".contains(byte) {
                        (*byte as char).to_string()
                    } else {
                        format!("%{byte:02X}")
                    }
                })
                .collect::<String>()
        })
        .collect::<Vec<_>>()
        .join("/");
    let kind = match &resource.kind {
        ResourceKind::File => "file",
        ResourceKind::Folder => "folder",
    };
    Some(format!(
        "gitnote://space/{}/{path}?kind={kind}",
        resource.space_id
    ))
}

#[cfg(test)]
mod tests {
    use super::{
        build_space_resource_uri, parse_space_resource_uri, Fixture, ResourceKind, SpaceResourceRef,
    };

    #[test]
    fn shared_uri_fixtures_parse_and_round_trip() {
        let fixtures: Vec<Fixture> =
            serde_json::from_str(include_str!("../../../tests/fixtures/space-uri.json")).unwrap();
        for fixture in fixtures {
            let parsed = parse_space_resource_uri(&fixture.uri);
            assert_eq!(parsed.is_some(), fixture.valid, "{}", fixture.name);
            if let Some(parsed) = parsed {
                assert_eq!(
                    Some(&parsed.space_id),
                    fixture.space_id.as_ref(),
                    "{}",
                    fixture.name
                );
                assert_eq!(
                    Some(&parsed.path),
                    fixture.path.as_ref(),
                    "{}",
                    fixture.name
                );
                let kind = match parsed.kind {
                    ResourceKind::File => "file",
                    ResourceKind::Folder => "folder",
                };
                assert_eq!(Some(kind), fixture.kind.as_deref(), "{}", fixture.name);
                assert_eq!(
                    build_space_resource_uri(&parsed).as_deref(),
                    Some(fixture.uri.as_str())
                );
            }
        }
    }

    #[test]
    fn rejects_windows_drive_paths() {
        let id = "01J00000000000000000000000";
        for uri in [
            format!("gitnote://space/{id}/C%3A/Windows/win.ini?kind=file"),
            format!("gitnote://space/{id}/C%3Afoo?kind=file"),
        ] {
            assert!(parse_space_resource_uri(&uri).is_none(), "{uri}");
        }
        for path in ["C:/Windows/win.ini", "C:foo"] {
            assert!(
                build_space_resource_uri(&SpaceResourceRef {
                    space_id: id.to_string(),
                    path: path.to_string(),
                    kind: ResourceKind::File,
                })
                .is_none(),
                "{path}"
            );
        }
    }
}
