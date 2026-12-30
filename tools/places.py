"""校验展会地点 CSV，成功时向标准输出写入 JSON 数组。"""
import argparse
import csv
import io
import json
import math
from pathlib import Path
import re
import sys


# The first label of each column is also the Excel template header.
HEADERS = {
    "id": ("ID", "地点ID", "标识"),
    "kind": ("类型", "类别"),
    "name": ("名称",),
    "hall": ("展馆", "馆", "馆号"),
    "x": ("X", "X坐标", "横坐标"),
    "y": ("Y", "Y坐标", "纵坐标"),
    "code": ("编号", "摊号", "展位号"),
    "width": ("宽", "宽度"),
    "depth": ("深", "深度"),
    "sub": ("副标题", "说明"),
    "tags": ("标签", "关键词"),
    "stamp": ("集章说明", "集章"),
}
FIELDS = {label.lower(): key for key, labels in HEADERS.items() for label in (key, *labels)}
REQUIRED = ("id", "kind", "name", "hall", "x", "y")
SIZED = {"booth", "biz", "creator", "show"}
KINDS = SIZED | {"entry", "leave", "gate", "help", "bag", "dress", "medical", "stamp", "food", "store", "wc"}
DECIMAL = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)")
CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
# Keep IDs compatible with the map's JavaScript lookup tables.
RESERVED_IDS = {
    ".", "..", "me", "prototype", "__proto__", "constructor", "hasOwnProperty", "isPrototypeOf",
    "propertyIsEnumerable", "toLocaleString", "toString", "valueOf", "__defineGetter__",
    "__defineSetter__", "__lookupGetter__", "__lookupSetter__",
}


def valid_text(value, limit):
    return 1 <= len(value) <= limit and not CONTROL.search(value)


def parse_header(cells):
    columns = {}
    for index, label in enumerate(cells, 1):
        key = FIELDS.get(label.lower())
        if not key:
            raise ValueError(f"第 1 行，第 {index} 列的表头 {label!r} 无法识别")
        if key in columns:
            raise ValueError(f"第 1 行，第 {index} 列与第 {columns[key]} 列重复（{key}）")
        columns[key] = index
    missing = [key for key in REQUIRED if key not in columns]
    if ("width" in columns) != ("depth" in columns):
        missing.append("depth" if "width" in columns else "width")
    if missing:
        raise ValueError("第 1 行缺少表头列 " + ", ".join(missing))
    return columns


def parse_place(cells, line, columns, seen):
    if len(cells) != len(columns):
        index = min(len(cells), len(columns)) + 1
        raise ValueError(f"第 {line} 行，第 {index} 列起数据有误，表头有 {len(columns)} 列，此行有 {len(cells)} 列")
    place = {key: value for key, value in zip(columns, cells) if value}

    def fail(key, message):
        column = f"第 {columns[key]} 列（{key}）" if key in columns else f"{key} 列"
        raise ValueError(f"第 {line} 行，{column}{message}")

    for key in REQUIRED:
        if key not in place:
            fail(key, "不能为空")
    identifier = place["id"]
    if identifier in RESERVED_IDS:
        fail("id", f"的 {identifier!r} 为保留字，请更换标识")
    if len(identifier) > 96 or any(not c.isalnum() and c not in "._-" for c in identifier):
        fail("id", "只能包含文字、数字、点、下划线和短横线，最多 96 个字符")
    if identifier in seen:
        fail("id", f"的 {identifier!r} 与第 {seen[identifier]} 行重复")
    seen[identifier] = line
    for key in ("name", "code", "sub", "tags", "stamp"):
        limit = 256 if key == "name" else 2048
        if key in place and not valid_text(place[key], limit):
            fail(key, f"请检查文本，最多 {limit} 个字符，不能含非法控制字符")
    kind = place["kind"]
    if kind not in KINDS:
        fail("kind", f"的类型 {kind!r} 无效，可用值为 " + ", ".join(sorted(KINDS)))
    if not re.fullmatch("[0-8]", place["hall"]):
        fail("hall", "必须是 0 至 8 的整数")
    hall = place["hall"] = int(place["hall"])
    sized = "width" in place or "depth" in place
    if not hall and (sized or kind in SIZED):
        fail("hall", "为 0 的地点不能具有宽深，请选择馆内位置或使用无尺寸的地点类型")
    if sized or kind in SIZED:
        for key in ("width", "depth"):
            if key not in place:
                fail(key, "缺失，必须同时填写宽和深")

    def number(key):
        value = place[key]
        parsed = float(value) if DECIMAL.fullmatch(value) else None
        if parsed is None or not math.isfinite(parsed):
            fail(key, f"必须为有限十进制数，收到 {value!r}")
        return parsed

    for axis, size, limit in (("x", "width", 269), ("y", "depth", 106)):
        low, high = (0, limit) if hall else (-359, 359)
        center = place[axis] = number(axis)
        if not low <= center <= high:
            fail(axis, f"超出范围，应在 {low} 到 {high} 米之间")
        if sized:
            span = place[size] = number(size)
            if span <= 0:
                fail(size, "必须大于 0")
            if span / 2 > min(center, limit - center) + 1e-9:
                fail(size, f"超出展馆边界，请核对 {axis} 中心坐标和尺寸")
    return place


def csv_error_column(record, delimiter):
    # csv.Error exposes no field number. Count only complete cells up to the
    # broken quote, including quoted cells with delimiters or doubled quotes.
    field = re.compile(fr'(?:"(?:[^"]|"")*"|[^"{delimiter}\r\n][^{delimiter}\r\n]*)?{delimiter}')
    column, offset = 1, 0
    while match := field.match(record, offset):
        if match.end() - offset - 1 > csv.field_size_limit():
            break
        column += 1
        offset = match.end()
    return column


def load_places(path):
    source = path.read_bytes().decode("utf-8-sig")
    # Python 3.9's CSV reader stops on NUL without identifying its field.
    # Substitute another forbidden control so we can report the exact column.
    stream = io.StringIO(source.replace("\0", "\x01"), newline="")
    header = stream.readline()
    stream.seek(0)
    delimiter = "，" if "，" in header and "," not in header else ","
    reader = csv.reader(stream, delimiter=delimiter, strict=True)
    places, seen = [], {}
    columns = None
    while True:
        # line_num counts physical lines, including newlines inside quoted cells.
        line, offset = reader.line_num + 1, stream.tell()
        try:
            row = next(reader, None)
        except csv.Error as error:
            column = csv_error_column(source[offset:stream.tell()], delimiter)
            raise ValueError(f"第 {line} 行，第 {column} 列的 CSV 格式有误（{error}）") from error
        if columns is None:
            columns = parse_header([cell.strip() for cell in row or []])
        elif row is None:
            return places
        elif row:
            places.append(parse_place([cell.strip() for cell in row], line, columns, seen))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path, help="UTF-8 编码的 places.csv 文件")
    args = parser.parse_args()
    try:
        places = load_places(args.csv)
    except UnicodeDecodeError as error:
        parser.error(f"{args.csv} 需要 UTF-8 编码，请在 Excel 中另存为 CSV UTF-8（字节 {error.start + 1}）")
    except (OSError, ValueError) as error:
        parser.error(f"{args.csv} {error}")
    json.dump(places, sys.stdout, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    print()


if __name__ == "__main__":
    main()
