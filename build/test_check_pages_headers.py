from email.message import Message
from urllib import request
import gzip
import unittest
import check_pages_headers as m

class Contract(unittest.TestCase):
    def run_case(self, *, media='text/css; charset=utf-8', encoding='gzip', body=None, vary=('Accept-Encoding',), status=200, url=None, cache=None):
        expected=b'body { color: navy; }\n'; dest='https://example.invalid/css/app.css'; headers=Message()
        headers['Content-Type']=media
        if encoding!='identity': headers['Content-Encoding']=encoding
        if cache: headers['Cache-Control']=cache
        for v in vary: headers['Vary']=v
        wire=gzip.compress(expected) if body is None else body
        return m.response_contract('css/app.css',dest,url or dest,status,headers,wire,'gzip',expected,{'text/css'})
    def test_valid_gzip_with_multiple_vary_headers(self):
        p=self.run_case(vary=('Origin','accept-encoding, Accept-Language')); self.assertEqual(p['encoding'],'gzip')
    def test_valid_identity(self):
        headers=Message(); headers['Content-Type']='text/css'; body=b'body { color: navy; }\n'; url='https://example.invalid/app.css'
        p=m.response_contract('app.css',url,url,200,headers,body,'identity',body,{'text/css'})
        self.assertEqual(p['wire_body_bytes'],len(body))
        self.assertEqual(p['encoding'],'identity')
    def test_wrong_type(self):
        with self.assertRaisesRegex(ValueError,'unexpected Content-Type'): self.run_case(media='text/plain')
    def test_missing_compression(self):
        with self.assertRaisesRegex(ValueError,'expected gzip response'): self.run_case(encoding='identity')
    def test_missing_vary(self):
        with self.assertRaisesRegex(ValueError,'missing Vary'): self.run_case(vary=('Origin',))
    def test_non_gzip_body(self):
        with self.assertRaisesRegex(ValueError,'gzip body does not decode'): self.run_case(body=b'not gzip')
    def test_decoding_to_stale_bytes(self):
        with self.assertRaisesRegex(ValueError,'differs from reviewed artifact'): self.run_case(body=gzip.compress(b'body { color: gray; }\n'))
    def test_bad_status_or_url(self):
        for d in ({'url':'https://example.invalid/other.css'},{'status':404}):
            with self.subTest(d=d),self.assertRaisesRegex(ValueError,'unexpected response URL or status'): self.run_case(**d)
    def test_redirect_not_followed(self):
        with self.assertRaisesRegex(ValueError,'unexpected HTTP 302 redirect'):
            m.RefuseRedirect().redirect_request(request.Request('https://example.invalid/a'),None,302,'',Message(),'https://example.invalid/b')
    def test_cache_policy_recorded_not_enforced(self):
        self.assertEqual(self.run_case(cache='max-age=300')['cache_control'],['max-age=300'])
        self.assertEqual(self.run_case()['cache_control'],[])
if __name__=='__main__': unittest.main(verbosity=2)
