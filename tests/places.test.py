"""Exercise the spreadsheet and scaffold tools without writing to the real catalog."""
import csv
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

TOOLS = Path(__file__).resolve().parents[1] / "tools"
sys.path.insert(0, str(TOOLS))
from places import load_places


class PlacesTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.path = self.root / "places.csv"
        (self.root / "tools").mkdir()
        for tool in ("places.py", "new_event.py"):
            shutil.copyfile(TOOLS / tool, self.root / "tools" / tool)

    def cli(self, tool, *args, success=True):
        result = subprocess.run([sys.executable, "-B", "tools/" + tool, *args], cwd=self.root,
                                capture_output=True, text=True, encoding="utf-8")
        if success:
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(result.stderr, "")
            return result.stdout
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout, "")
        self.assertNotIn("Traceback", result.stderr)
        return result.stderr

    def read(self, text):
        self.path.write_bytes(text.encode("utf-8"))
        return load_places(self.path)

    def test_excel_template_round_trip(self):
        self.cli("new_event.py", "myexpo", "--name", "新年展", "--date", "2027-01-02",
                 "--date", "2027-01-01", "--halls", "1,3,7")
        target = self.root / "events" / "myexpo"
        self.assertEqual({p.name for p in target.iterdir()}, {"event.json", "layout.json", "places.csv"})
        self.assertEqual(json.loads((target / "event.json").read_text("utf-8")), {
            "id": "MYEXPO", "name": "新年展", "brand": "MYEXPO", "venue": "necc",
            "dates": ["2027-01-01", "2027-01-02"],
            "halls": [{"id": i, "name": f"{i}.1 馆"} for i in (1, 3, 7)]
        })
        self.assertEqual(json.loads((target / "layout.json").read_text("utf-8")),
                         {"places": [], "rows": [], "stamps": {}})
        path = target / "places.csv"
        self.assertEqual(path.read_bytes(), "ID,类型,名称,展馆,X,Y,编号,宽,深,副标题,标签,集章说明\r\n".encode("utf-8-sig"))
        self.assertEqual(json.loads(self.cli("places.py", path)), [])
        with path.open("a", encoding="utf-8", newline="") as file:
            csv.writer(file).writerow(["001", "booth", '画室, "甲"，乙', 1, 115, 43, "0009",
                                       2.5, 1, "一行\r\n二行", "漫画,画集", "凭票盖章"])
        self.assertEqual(json.loads(self.cli("places.py", path)), [
            {"id": "001", "kind": "booth", "name": '画室, "甲"，乙', "hall": 1,
             "x": 115, "y": 43, "code": "0009", "width": 2.5, "depth": 1,
             "sub": "一行\r\n二行", "tags": "漫画,画集", "stamp": "凭票盖章"}
        ])

    def test_mixed_headers_reordered_and_optional_columns(self):
        self.assertEqual(self.read(" Y，id，kind，名称，馆号，X，code\n359，00，help，南区，0，-359，\n"),
                         [{"id": "00", "kind": "help", "name": "南区", "hall": 0, "x": -359, "y": 359}])
        data = self.read("id,kind,name,hall,x,y,width,depth,stamp\n\n"
                         "A,entry,入口,1,0,106,,,\nB,stamp,小屋,8,268.75,8.1,.5,1,01\n")
        self.assertNotIn("width", data[0])
        self.assertNotIn("stamp", data[0])
        self.assertEqual(data[1]["width"], .5)
        self.assertEqual(data[1]["stamp"], "01")

    def test_reject_bad_headers_and_row_lengths(self):
        heading = "id,kind,name,hall,x,y"
        for data, error in [
            ("", "缺少表头列"), ("ID,类型", "name"), (heading + ",typo", "第 7 列"),
            (heading + ",名称", "第 3 列重复"), (heading + ",width", "depth"),
            (heading + ",depth", "width"), (heading + "\n1,help,甲,1,5", "第 6 列"),
            (heading + "\n1,help,甲,1,5,3,7", "第 7 列"),
            (heading + '\n1,help,"未闭合,1,5,3', "第 2 行，第 3 列"),
            (heading + '\n1,help,"甲,""乙""","1"x,5,3', "第 2 行，第 4 列"),
        ]:
            with self.subTest(data=data), self.assertRaisesRegex(ValueError, error):
                self.read(data)

    def test_reject_incomplete_or_invalid_cells(self):
        heading = "id,kind,name,hall,x,y,width,depth\n"
        for row, key in [
            (",help,甲,1,5,6,,", "id"), ("A,help, ,1,5,6,,", "name"),
            ("A,help,甲,1,5,,,", "y"), ("A,other,甲,1,5,6,,", "kind"),
            ("A,help,甲,1.0,5,6,,", "hall"), ("A,help,甲,9,5,6,,", "hall"),
            ("A,help,甲,1,5,6,,2", "width"), ("A,help,甲,1,5,6,2,", "depth"),
            ("A,help,甲,1,5,6,2,-1", "depth"), ("A,booth,甲,1,5,6,0,1", "width"),
            ("A,biz,甲,1,1,6,3,1", "width"), ("A,creator,甲,1,5,105,2,3", "depth"),
            ("A,help,甲,0,5,6,2,2", "hall"), ("A,biz,甲,0,5,6,,", "hall"),
            ("A,help,甲,1,-.1,6,,", "x"), ("A,help,甲,1,5,106.1,,", "y"),
            ("A,help,甲,0,5,-360,,", "y"), ("A,help,甲,1,270,6,,", "x"),
            *(("A,help,甲,1," + bad + ",6,,", "x") for bad in ("NaN", "inf", "1_0", "2米", "1e999", "1.2.3")),
            *(("A," + kind + ",甲,1,5,6,,", "width") for kind in ("booth", "biz", "creator", "show")),
        ]:
            with self.subTest(row=row), self.assertRaisesRegex(ValueError, f"第 2 行.*（{key}）"):
                self.read(heading + row)
        with self.assertRaisesRegex(ValueError, "width"):
            self.read("id,kind,name,hall,x,y\nA,booth,甲,1,5,6")

    def test_invalid_file_reports_row_and_emits_no_partial_json(self):
        self.path.write_text('id,kind,name,hall,x,y\n001,help,"甲\n乙",1,5,6\n 001 ,wc,丙,1,6,7', "utf-8")
        error = self.cli("places.py", self.path, success=False)
        self.assertIn("places.csv", error)
        self.assertRegex(error, "第 4 行.*第 1 列.*id.*第 2 行重复")
        self.path.write_bytes(b"\xff")
        self.assertIn("UTF-8", self.cli("places.py", self.path, success=False))

    def test_identifiers_and_text_follow_map_limits(self):
        heading = "id,kind,name,hall,x,y,sub\n"
        for identifier in ("me", "..", "toString", "__proto__", "a b", "💡", "a" * 97):
            with self.subTest(identifier=identifier), self.assertRaisesRegex(ValueError, "第 1 列.*id"):
                self.read(heading + f"{identifier},help,咨询,1,5,6,")
        for name in ("甲" * 257, "甲\x00乙"):
            with self.assertRaisesRegex(ValueError, "第 3 列.*name"):
                self.read(heading + f"A,help,{name},1,5,6,")
        with self.assertRaisesRegex(ValueError, "第 7 列.*sub"):
            self.read(heading + "A,help,服务台,1,5,6," + "字" * 2049)
        self.assertEqual(self.read(heading + "壹-A.01_2,help,咨询,1,5,6,")[0]["id"], "壹-A.01_2")

    def test_scaffold_never_overwrites_existing_event(self):
        args = ["new_event.py", "test-1_x", "--name", "展会", "--date", "2028-02-29",
                "--halls", "7，1", "--brand", "新展"]
        self.cli(*args)
        target = self.root / "events" / "test-1_x"
        event = json.loads((target / "event.json").read_text("utf-8"))
        self.assertEqual((event["id"], event["brand"]), ("TEST-1_X", "新展"))
        (target / "places.csv").write_text("保留手工内容", "utf-8")
        before = {p.name: p.read_bytes() for p in target.iterdir()}
        self.assertIn("已存在", self.cli(*args, success=False))
        self.assertEqual(before, {p.name: p.read_bytes() for p in target.iterdir()})

    def test_invalid_scaffold_leaves_no_directory(self):
        for index, value in [(0, "../new"), (0, "a"), (0, "A1"), (0, "a" * 25),
                             (2, "  "), (4, "2027-02-29"), (4, "20270101"), (6, "0"),
                             (6, "1,9"), (6, "1,1"), (6, "2,"), (8, "b" * 33)]:
            args = ["myexpo", "--name", "展会", "--date", "2027-01-01", "--halls", "1", "--brand", "新展"]
            args[index] = value
            with self.subTest(index=index, value=value):
                self.cli("new_event.py", *args, success=False)
        self.assertEqual(list(self.root.iterdir()), [self.root / "tools"])


if __name__ == "__main__":
    unittest.main()
