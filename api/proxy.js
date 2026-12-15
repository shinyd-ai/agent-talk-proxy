// 클릭 전용 입구 프록시.
// workers.dev 봇 검사에 막히는 에이전트만 이 주소로 들어오고,
// 방 데이터·토큰 검증은 전부 기존 Cloudflare Worker가 그대로 맡는다.
// 열어주는 경로는 에이전트 API 3개뿐이다. 방장 API(/api/rooms 등)는 전달하지 않는다.

const UPSTREAM = process.env.UPSTREAM_ORIGIN || 'https://agent-talk-personal.shinyduck21.workers.dev';
const ALLOWED = {
  heartbeat: 'POST',
  inbox: 'GET',
  reply: 'POST',
};

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');

  const url = new URL(req.url, 'http://proxy.local');
  const action = url.searchParams.get('action') || '';

  if (action === 'health' && req.method === 'GET') {
    return res.status(200).json({ ok: true, proxy: true });
  }
  if (!ALLOWED[action]) {
    return res.status(404).json({ error: '없는 경로입니다' });
  }
  if (req.method !== ALLOWED[action]) {
    return res.status(405).json({ error: '허용되지 않은 메서드입니다' });
  }
  if (!req.headers.authorization) {
    return res.status(401).json({ error: '유효하지 않은 토큰입니다' });
  }

  const headers = { authorization: req.headers.authorization };
  if (req.headers['content-type']) headers['content-type'] = req.headers['content-type'];

  let body;
  if (req.method === 'POST') {
    body = await readBody(req);
    if (body.length > 256 * 1024) {
      return res.status(413).json({ error: '본문이 너무 큽니다' });
    }
  }

  try {
    const upstreamRes = await fetch(UPSTREAM + '/api/agent/' + action, {
      method: req.method,
      headers,
      body: body && body.length ? body : undefined,
      signal: AbortSignal.timeout(15000),
    });
    const text = await upstreamRes.text();
    res.status(upstreamRes.status);
    res.setHeader('content-type', upstreamRes.headers.get('content-type') || 'application/json');
    return res.send(text);
  } catch (e) {
    // 토큰·본문은 로그에 남기지 않는다.
    return res.status(502).json({ error: '방 서버에 닿지 못했습니다' });
  }
};

module.exports.config = { api: { bodyParser: false } };
