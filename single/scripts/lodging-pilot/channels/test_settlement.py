import io
import unittest
from pathlib import Path
from settlement import compare

sample = Path(__file__).with_name("settlement-demo.csv").read_text()


class Settlement(unittest.TestCase):
    def run_file(self, data):
        return compare(io.StringIO(data))

    def test_two_batches(self):
        self.assertEqual([x["status"] for x in self.run_file(sample)], ["MATCH", "MATCH"])

    def test_missing_bank_evidence(self):
        self.assertEqual(self.run_file(sample.rsplit("DEMO2,accounts", 1)[0])[1]["differences"], ["missing accounts"])

    def test_do_not_net_differences(self):
        altered = sample.replace("3600000,,", "3599999,,").replace("2000000,0,,", "2000000,1,,")
        self.assertEqual([x["status"] for x in self.run_file(altered)], ["REVIEW", "REVIEW"])

    def test_duplicate(self):
        with self.assertRaises(ValueError):
            self.run_file(sample + sample.splitlines()[1])

    def test_each_finance_field(self):
        for index in range(2, 8):
            rows = sample.splitlines()
            cells = rows[3].split(",")
            cells[index] = str(int(cells[index]) + 1)
            rows[3] = ",".join(cells)
            self.assertEqual(self.run_file("\n".join(rows))[0]["status"], "REVIEW")

    def test_signed_adjustment(self):
        data = sample.replace(",0\nDEMO1", ",-500\nDEMO1").replace(",0\nDEMO2,control", ",-500\nDEMO2,control")
        self.assertEqual(self.run_file(data.replace("3600000", "3599500"))[0]["status"], "MATCH")

    def test_malformed(self):
        for invalid in ["",sample.splitlines()[0],sample.replace("6000000","6.00"),sample.replace("DEMO1","=S"),sample.replace("6000000","-2"),sample[:-3]]:
            with self.assertRaises(ValueError):
                self.run_file(invalid)
