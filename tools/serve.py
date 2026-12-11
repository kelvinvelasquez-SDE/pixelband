# Servidor local con cleanUrls (/screen -> screen.html), igual que Vercel
import http.server, os, sys
class H(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        p = self.path.split('?')[0]
        if p != '/' and '.' not in os.path.basename(p) and os.path.exists('.' + p + '.html'):
            self.path = p + '.html' + (self.path[len(p):])
        return super().do_GET()
http.server.ThreadingHTTPServer(('0.0.0.0', int(sys.argv[1]) if len(sys.argv) > 1 else 5173), H).serve_forever()
