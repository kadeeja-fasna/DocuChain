import unittest
from blockchain import Blockchain


class TestBlockchain(unittest.TestCase):

    def setUp(self):
        self.blockchain = Blockchain()
        self.blockchain.add_block("document_hash_123")
        self.blockchain.add_block("document_hash_456")

    # Test 1: Check genesis block
    def test_genesis_block(self):
        self.assertEqual(self.blockchain.chain[0].index, 0)
        self.assertEqual(self.blockchain.chain[0].previous_hash, "0")

    # Test 2: Check whether blocks are added
    def test_add_block(self):
        self.assertEqual(len(self.blockchain.chain), 3)

    # Test 3: Check valid blockchain
    def test_valid_blockchain(self):
        self.assertTrue(self.blockchain.is_chain_valid())

    # Test 4: Detect document tampering
    def test_tampered_block(self):
        self.blockchain.chain[1].document_hash = "modified_hash"

        self.assertFalse(self.blockchain.is_chain_valid())

    # Test 5: Detect broken previous hash link
    def test_broken_previous_hash(self):
        block = self.blockchain.chain[2]
        block.previous_hash = "wrong_previous_hash"
        block.hash = block.calculate_hash()

        self.assertFalse(self.blockchain.is_chain_valid())


if __name__ == "__main__":
    unittest.main()