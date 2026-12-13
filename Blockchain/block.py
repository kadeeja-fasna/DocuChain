import hashlib
import json
from datetime import datetime


class Block:

    def __init__(self, index, document_hash, previous_hash):

        self.index = index
        self.timestamp = datetime.now().isoformat()
        self.document_hash = document_hash
        self.previous_hash = previous_hash
        self.hash = self.calculate_hash()

    def calculate_hash(self):

        block_data = {
            "index": self.index,
            "timestamp": self.timestamp,
            "document_hash": self.document_hash,
            "previous_hash": self.previous_hash
        }

        block_string = json.dumps(block_data, sort_keys=True)

        return hashlib.sha256(block_string.encode()).hexdigest()