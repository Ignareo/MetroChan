#!/usr/bin/env python3
"""校验 config.yaml，并把默认参数 / 预置路线烘焙进 index.html 的 app-config 块。

用法：
    python3 -m pip install -r requirements.txt
    python3 scripts/sync_config.py                 # 校验并写入 index.html
    python3 scripts/sync_config.py --check         # 只校验，检查 index.html 是否过期
    python3 scripts/sync_config.py --config path/to/config.yaml

脚本只替换 APP_CONFIG 标记之间的内容，不改动 index.html 的其他部分（包括未提交的改动）。
"""
from __future__ import annotations

import argparse
import datetime as _dt
import json
import re
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
START = "<!-- APP_CONFIG:START -->"
END = "<!-- APP_CONFIG:END -->"


class ConfigError(Exception):
    """配置或目标文件不符合契约。"""


def _fail(msg: str) -> None:
    raise ConfigError(msg)


def _is_int(value) -> bool:
    # bool 是 int 的子类，这里必须排除
    return isinstance(value, int) and not isinstance(value, bool)


def _require_int(mapping: dict, key: str, lo: int, hi: int, where: str) -> int:
    if key not in mapping:
        _fail(f"{where}.{key} 缺失")
    value = mapping[key]
    if not _is_int(value):
        _fail(f"{where}.{key} 必须是整数（布尔值不算整数），实际是 {type(value).__name__}")
    if not lo <= value <= hi:
        _fail(f"{where}.{key}={value} 超出 {lo}–{hi} 范围")
    return value


def load_stations() -> dict:
    path = ROOT / "data" / "metro_data.json"
    try:
        with path.open(encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, json.JSONDecodeError) as exc:
        _fail(f"无法读取站点数据 {path}: {exc}")
    stations = data.get("stations")
    if not isinstance(stations, dict) or not stations:
        _fail(f"{path} 缺少非空的 stations 对象")
    return stations


def validate(cfg, stations: dict) -> dict:
    """校验整份配置，返回可注入的规范化 payload。"""
    if not isinstance(cfg, dict):
        _fail("配置根节点必须是映射（mapping）")
    for key in ("defaults", "route_presets"):
        if key not in cfg:
            _fail(f"配置根节点缺少 {key}")

    defaults = cfg["defaults"]
    if not isinstance(defaults, dict):
        _fail("defaults 必须是映射")

    out_defaults = {
        "workday_fare": _require_int(defaults, "workday_fare", 3, 15, "defaults"),
        "weekend_fare": _require_int(defaults, "weekend_fare", 3, 15, "defaults"),
        "weekend_trips": _require_int(defaults, "weekend_trips", 0, 8, "defaults"),
    }

    start_date = defaults.get("start_date")
    if not isinstance(start_date, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", start_date):
        _fail("defaults.start_date 必须是 ISO 日期 YYYY-MM-DD")
    try:
        _dt.date.fromisoformat(start_date)
    except ValueError as exc:
        _fail(f"defaults.start_date={start_date} 不是有效日期: {exc}")
    out_defaults["start_date"] = start_date

    makeup = defaults.get("makeup_weekends")
    if not isinstance(makeup, bool):
        _fail("defaults.makeup_weekends 必须是布尔值（true / false）")
    out_defaults["makeup_weekends"] = makeup

    saturday = defaults.get("saturday_work")
    if not isinstance(saturday, bool):
        _fail("defaults.saturday_work 必须是布尔值（true / false）")
    out_defaults["saturday_work"] = saturday

    presets = cfg["route_presets"]
    if not isinstance(presets, list) or not presets:
        _fail("route_presets 必须是非空列表")
    out_presets = []
    for i, item in enumerate(presets):
        where = f"route_presets[{i}]"
        if not isinstance(item, dict):
            _fail(f"{where} 必须是映射")
        for key in ("from", "to"):
            value = item.get(key)
            if not isinstance(value, str) or not value.strip():
                _fail(f"{where}.{key} 必须是非空字符串")
        frm, to = item["from"].strip(), item["to"].strip()
        if frm == to:
            _fail(f"{where} 起终点不能相同：{frm}")
        for key, station in (("from", frm), ("to", to)):
            if station not in stations:
                _fail(f"{where}.{key}={station} 不在 data/metro_data.json 的站点列表中")
        label = item.get("label")
        if label is not None:
            if not isinstance(label, str) or not label.strip():
                _fail(f"{where}.label 必须是非空字符串")
            label = label.strip()
        entry = {"from": frm, "to": to}
        if label:
            entry["label"] = label
        out_presets.append(entry)

    return {"defaults": out_defaults, "route_presets": out_presets}


def render_block(payload: dict) -> str:
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    # 防止配置内容提前闭合 <script>，也避免 HTML 解析器误处理 & / U+2028 / U+2029
    raw = (raw.replace("<", "\\u003c").replace(">", "\\u003e")
              .replace("&", "\\u0026").replace("\u2028", "\\u2028")
              .replace("\u2029", "\\u2029"))
    # 注入点位于原有主 <script> 内部（METRO_DATA 之后、LINE_COLORS 之前），
    # 因此标记块先闭合再重开主 <script>，保证 app-config 是独立且可执行的脚本。
    return (START + '\n</script>\n<script id="app-config">window.__APP_CONFIG__='
            + raw + ";</script>\n<script>\n" + END)


def sync(index_path: Path, block: str, check_only: bool, count: int) -> int:
    try:
        text = index_path.read_text(encoding="utf-8")
    except OSError as exc:
        _fail(f"无法读取 {index_path}: {exc}")
    i = text.find(START)
    if i < 0:
        _fail(f"{index_path} 中未找到 {START}；请先在 METRO_DATA 之后、LINE_COLORS 之前加入标记块，脚本不会覆盖整份文件")
    j = text.find(END, i + len(START))
    if j < 0:
        _fail(f"{index_path} 中未找到配对的 {END}")
    if text.find(START, i + len(START)) >= 0 or text.find(END, j + len(END)) >= 0:
        _fail(f"{index_path} 中 APP_CONFIG 标记不唯一，请人工检查")

    current = text[i:j + len(END)]
    if current == block:
        print(f"[OK] index.html 配置块已是最新（{count} 条预置路线）")
        return 0
    if check_only:
        print("[FAIL] index.html 的配置块缺失或已过期，请运行 python3 scripts/sync_config.py",
              file=sys.stderr)
        return 1

    index_path.write_text(text[:i] + block + text[j + len(END):], encoding="utf-8")
    print(f"[OK] 已把配置写入 index.html（{count} 条预置路线）")
    return 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="校验 config.yaml 并注入 index.html")
    parser.add_argument("--config", default="config.yaml", help="YAML 配置路径（默认 ./config.yaml）")
    parser.add_argument("--check", action="store_true", help="只校验配置与 index.html 是否同步，不写入")
    args = parser.parse_args(argv)

    config_path = Path(args.config)
    try:
        raw_text = config_path.read_text(encoding="utf-8")
    except OSError as exc:
        print(f"[FAIL] 无法读取配置 {config_path}: {exc}", file=sys.stderr)
        return 2

    try:
        cfg = yaml.safe_load(raw_text)
        payload = validate(cfg, load_stations())
        return sync(ROOT / "index.html", render_block(payload), args.check,
                    len(payload["route_presets"]))
    except yaml.YAMLError as exc:
        print(f"[FAIL] YAML 解析失败: {exc}", file=sys.stderr)
        return 2
    except ConfigError as exc:
        print(f"[FAIL] 配置校验失败: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
