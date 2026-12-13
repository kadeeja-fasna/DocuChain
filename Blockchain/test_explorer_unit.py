import unittest

from blockchain import Blockchain
from explorer import get_explorer_data


class TestBlockchainExplorer(unittest.TestCase):

    def setUp(self):
        self.blockchain = Blockchain()
        self.blockchain.add_block("document_hash_123")
        self.blockchain.add_block("document_hash_456")

    # Test 1: Check number of blocks
    def test_block_count(self):
        data = get_explorer_data(self.blockchain)
        self.assertEqual(len(data), 3)

    # Test 2: Check block information
    def test_block_information(self):
        data = get_explorer_data(self.blockchain)

        self.assertIn("index", data[0])
        self.assertIn("timestamp", data[0])
        self.assertIn("document_hash", data[0])
        self.assertIn("previous_hash", data[0])
        self.assertIn("block_hash", data[0])

    # Test 3: Check blockchain validation status
    def test_chain_validity(self):
        data = get_explorer_data(self.blockchain)

        for block in data:
            self.assertTrue(block["chain_valid"])

    # Test 4: Check invalid blockchain status
    def test_invalid_chain(self):
        self.blockchain.chain[1].document_hash = "modified_hash"

        data = get_explorer_data(self.blockchain)

        for block in data:
            self.assertFalse(block["chain_valid"])


if __name__ == "__main__":
    unittest.main()