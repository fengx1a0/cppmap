"""在 events/ 下新建一个空白展会，不覆盖已有场次。"""
import argparse
from contextlib import ExitStack
import csv
from datetime import date
import json
from pathlib import Path
import re

from places import HEADERS, valid_text


EVENTS = Path(__file__).resolve().parents[1] / "events"


def parse_date(value):
    try:
        if date.fromisoformat(value).isoformat() == value:
            return value
    except ValueError:
        pass
    raise argparse.ArgumentTypeError(f"无效日期 {value!r}，请按 YYYY-MM-DD 填写")


def parse_halls(value):
    halls = []
    for item in value.replace("，", ",").split(","):
        number = item.strip()
        if not re.fullmatch("[1-8]", number):
            raise argparse.ArgumentTypeError("展馆必须是用逗号分隔的 1 至 8 的整数")
        if int(number) in halls:
            raise argparse.ArgumentTypeError(f"展馆 {number} 重复")
        halls.append(int(number))
    return [{"id": hall, "name": f"{hall}.1 馆"} for hall in halls]


def create_event(target, event):
    if target.parent.is_symlink():
        raise ValueError(f"{target.parent} 是符号链接，请使用项目中的 events 目录")
    layout = {"places": [], "rows": [], "stamps": {}}
    with ExitStack() as rollback:
        # Reserve the directory before writing. Concurrent runs cannot replace it.
        target.mkdir(parents=True)
        rollback.callback(target.rmdir)
        for name, data in (("event.json", event), ("layout.json", layout), ("places.csv", None)):
            path = target / name
            encoding = "utf-8-sig" if data is None else "utf-8"
            with path.open("x", encoding=encoding, newline="") as file:
                rollback.callback(path.unlink)
                if data is None:
                    csv.writer(file).writerow([labels[0] for labels in HEADERS.values()])
                else:
                    json.dump(data, file, ensure_ascii=False, indent=2)
                    file.write("\n")
        rollback.pop_all()


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("slug", help="场次目录名，例如 myexpo")
    parser.add_argument("--name", required=True, type=str.strip, help="展会全名")
    parser.add_argument("--brand", type=str.strip, help="展会简称，默认为大写目录名")
    parser.add_argument("--date", required=True, action="append", type=parse_date,
                        help="展会日期 YYYY-MM-DD，多日可重复传入")
    parser.add_argument("--halls", required=True, type=parse_halls, help="开放展馆，例如 1,3,7")
    args = parser.parse_args()
    if not re.fullmatch("[a-z][a-z0-9_-]{1,23}", args.slug):
        parser.error("场次目录名须为 2 至 24 个字符，以小写字母开头，只能包含小写字母、数字、_ 和 -")
    if not valid_text(args.name, 256):
        parser.error("--name 须为 1 至 256 个字符，不能含非法控制字符")
    if args.brand is not None and not valid_text(args.brand, 32):
        parser.error("--brand 须为 1 至 32 个字符，不能含非法控制字符")
    if len(args.date) > 366:
        parser.error("--date 最多可指定 366 天")
    if len(set(args.date)) != len(args.date):
        parser.error("--date 中的日期不能重复")
    identifier = args.slug.upper()
    event = {
        "id": identifier,
        "name": args.name,
        "brand": args.brand or identifier,
        "dates": sorted(args.date),
        "venue": "necc",
        "halls": args.halls,
    }
    target = EVENTS / args.slug
    try:
        create_event(target, event)
    except FileExistsError:
        parser.error(f"{target} 已存在，未覆盖已有内容")
    except (OSError, ValueError) as error:
        parser.error(str(error))
    print(f"已创建 events/{args.slug}/，请填写 places.csv 或 layout.json。")
    print(f"检查场次可运行 npm run check:event -- {args.slug}")


if __name__ == "__main__":
    main()
