import json
import os
import sys
from http.server import HTTPServer, BaseHTTPRequestHandler
from sentence_transformers import SentenceTransformer

# Load GTE Chinese sentence embedding model
MODEL_PATH = "D:/AI_Models/embedding_models/damo/nlp_gte_sentence-embedding_chinese-base"
print(f"[Embedding Service] Loading GTE model from: {MODEL_PATH} ...")

try:
    # Explicitly enforce CPU execution to keep GPU memory clean, or auto-detect
    model = SentenceTransformer(MODEL_PATH)
    print("[Embedding Service] GTE Model loaded successfully! (Dimension: 768)")
except Exception as e:
    print(f"[Embedding Service] Error loading model: {e}")
    sys.exit(1)

class EmbeddingRequestHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        # Silence standard HTTP logs to keep console clean
        pass

    def _set_headers(self, status=200):
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_OPTIONS(self):
        self._set_headers(200)

    def do_POST(self):
        if self.path == "/embeddings":
            content_length = int(self.headers["Content-Length"])
            post_data = self.rfile.read(content_length)
            try:
                data = json.loads(post_data.decode("utf-8"))
                texts = data.get("texts", [])
                
                if isinstance(texts, str):
                    texts = [texts]

                if not texts:
                    self._set_headers(400)
                    self.wfile.write(json.dumps({"error": "No texts provided"}).encode("utf-8"))
                    return

                # Calculate dense vector embeddings (returns List[List[float]])
                embeddings = model.encode(texts).tolist()
                
                self._set_headers(200)
                self.wfile.write(json.dumps({"embeddings": embeddings}).encode("utf-8"))
            except Exception as e:
                print(f"[Embedding Service] Error processing request: {e}")
                self._set_headers(500)
                self.wfile.write(json.dumps({"error": str(e)}).encode("utf-8"))
        else:
            self._set_headers(404)
            self.wfile.write(json.dumps({"error": "Not Found"}).encode("utf-8"))

def run(port=3002):
    server_address = ("", port)
    httpd = HTTPServer(server_address, EmbeddingRequestHandler)
    print(f"[Embedding Service] Running on http://localhost:{port} (PID: {os.getpid()})")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    print("[Embedding Service] Stopping...")

if __name__ == "__main__":
    run()
