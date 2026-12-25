import http.server, os, pathlib
sources=[os.environ[k] for k in ['PRIOR','BRIDGE','DEACT','WRITER']]
selector=pathlib.Path(os.environ['SELECTOR'])
class Handler(http.server.SimpleHTTPRequestHandler):
    def translate_path(self,path):
        self.directory=sources[int(selector.read_text())]
        return super().translate_path(path)
    def end_headers(self):
        self.send_header('Cache-Control','no-store')
        super().end_headers()
http.server.ThreadingHTTPServer(('127.0.0.1',8937),Handler).serve_forever()
