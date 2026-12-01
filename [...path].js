const { Pool } = require('@neondatabase/serverless');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

let pool;
function db() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL belum diatur di Vercel Environment Variables.');
  if (!pool) pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  return pool;
}
async function schema() {
  const p = db();
  await p.query(`CREATE TABLE IF NOT EXISTS users (
    id BIGSERIAL PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL, business_name TEXT NOT NULL DEFAULT '',
    business_type TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await p.query(`CREATE TABLE IF NOT EXISTS financial_records (
    id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    period TEXT NOT NULL, revenue DOUBLE PRECISION NOT NULL DEFAULT 0,
    cogs DOUBLE PRECISION NOT NULL DEFAULT 0, expenses DOUBLE PRECISION NOT NULL DEFAULT 0,
    assets DOUBLE PRECISION NOT NULL DEFAULT 0, liabilities DOUBLE PRECISION NOT NULL DEFAULT 0,
    equity DOUBLE PRECISION NOT NULL DEFAULT 0, cash DOUBLE PRECISION NOT NULL DEFAULT 0,
    current_assets DOUBLE PRECISION NOT NULL DEFAULT 0, current_liabilities DOUBLE PRECISION NOT NULL DEFAULT 0,
    cash_in DOUBLE PRECISION NOT NULL DEFAULT 0, cash_out DOUBLE PRECISION NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(user_id, period)
  )`);
}
function parseCookies(req) {
  const raw = req.headers.cookie || '';
  return Object.fromEntries(raw.split(';').map(v => v.trim().split(/=(.*)/s).slice(0,2)).filter(v => v.length === 2).map(([k,v]) => [k, decodeURIComponent(v)]));
}
function cookie(token, maxAge=604800) {
  return `finsight_session=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Secure; Max-Age=${maxAge}`;
}
function send(res, status, data) { res.status(status).json(data); }
function secret() {
  const s = process.env.JWT_SECRET;
  if (!s || s.length < 32) throw new Error('JWT_SECRET belum diatur atau kurang dari 32 karakter di Vercel.');
  return s;
}
async function auth(req) {
  const token = parseCookies(req).finsight_session;
  if (!token) return null;
  try {
    const payload = jwt.verify(token, secret());
    const result = await db().query('SELECT id, name, email, business_name, business_type FROM users WHERE id=$1', [payload.id]);
    return result.rows[0] || null;
  } catch { return null; }
}
const fields = ['revenue','cogs','expenses','assets','liabilities','equity','cash','current_assets','current_liabilities','cash_in','cash_out'];
function validateRecord(body) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(body.period || ''))) return 'Periode harus berformat YYYY-MM.';
  const out = { period: body.period };
  for (const f of fields) { const n = Number(body[f] ?? 0); if (!Number.isFinite(n) || n < 0) return `Nilai ${f} harus berupa angka nol atau lebih.`; out[f] = n; }
  return out;
}
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    await schema();
    const path = '/' + (Array.isArray(req.query.path) ? req.query.path.join('/') : String(req.query.path || ''));
    const method = req.method;
    if (method === 'POST' && path === '/register') {
      const { name, email, password, businessName='', businessType='' } = req.body || {};
      if (!String(name||'').trim() || !String(email||'').trim() || !password) return send(res,400,{error:'Nama, email, dan kata sandi wajib diisi.'});
      if (String(password).length < 8) return send(res,400,{error:'Kata sandi minimal 8 karakter.'});
      const normalized = String(email).trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(normalized)) return send(res,400,{error:'Format email tidak valid.'});
      const hash = await bcrypt.hash(password, 12);
      try {
        const result = await db().query('INSERT INTO users(name,email,password_hash,business_name,business_type) VALUES($1,$2,$3,$4,$5) RETURNING id', [String(name).trim(), normalized, hash, String(businessName).trim(), String(businessType).trim()]);
        const token = jwt.sign({id:result.rows[0].id}, secret(), {expiresIn:'7d'});
        res.setHeader('Set-Cookie',cookie(token)); return send(res,200,{ok:true});
      } catch(e) { if (e.code === '23505') return send(res,409,{error:'Email sudah terdaftar.'}); throw e; }
    }
    if (method === 'POST' && path === '/login') {
      const {email,password} = req.body || {};
      const result = await db().query('SELECT * FROM users WHERE email=$1',[String(email||'').trim().toLowerCase()]);
      const user = result.rows[0];
      if (!user || !(await bcrypt.compare(String(password||''),user.password_hash))) return send(res,401,{error:'Email atau kata sandi salah.'});
      const token = jwt.sign({id:user.id},secret(),{expiresIn:'7d'});
      res.setHeader('Set-Cookie',cookie(token)); return send(res,200,{ok:true});
    }
    if (method === 'POST' && path === '/logout') { res.setHeader('Set-Cookie',cookie('',0)); return send(res,200,{ok:true}); }
    const user = await auth(req);
    if (!user) return send(res,401,{error:'Silakan login kembali.'});
    if (method === 'GET' && path === '/me') return send(res,200,{user});
    if (method === 'PUT' && path === '/profile') {
      const {name,business_name,business_type}=req.body||{};
      if (!String(name||'').trim()) return send(res,400,{error:'Nama pengguna wajib diisi.'});
      await db().query('UPDATE users SET name=$1,business_name=$2,business_type=$3 WHERE id=$4',[String(name).trim(),String(business_name||'').trim(),String(business_type||'').trim(),user.id]);
      return send(res,200,{ok:true});
    }
    if (method === 'GET' && path === '/records') {
      const r=await db().query('SELECT id,period,revenue,cogs,expenses,assets,liabilities,equity,cash,current_assets,current_liabilities,cash_in,cash_out FROM financial_records WHERE user_id=$1 ORDER BY period DESC',[user.id]);
      return send(res,200,r.rows);
    }
    if (method === 'POST' && path === '/records') {
      const r=validateRecord(req.body||{}); if(typeof r==='string') return send(res,400,{error:r});
      const cols=['user_id','period',...fields], vals=[user.id,r.period,...fields.map(f=>r[f])];
      const placeholders=vals.map((_,i)=>`$${i+1}`).join(',');
      const updates=fields.map(f=>`${f}=EXCLUDED.${f}`).join(',');
      await db().query(`INSERT INTO financial_records(${cols.join(',')}) VALUES(${placeholders}) ON CONFLICT(user_id,period) DO UPDATE SET ${updates}` ,vals);
      return send(res,200,{ok:true});
    }
    if (method === 'DELETE' && path.startsWith('/records/')) {
      const id=path.split('/').pop();
      const r=await db().query('DELETE FROM financial_records WHERE id=$1 AND user_id=$2',[id,user.id]);
      if(!r.rowCount) return send(res,404,{error:'Data tidak ditemukan.'});
      return send(res,200,{ok:true});
    }
    if (method === 'POST' && path === '/import') {
      const rows=req.body?.rows;
      if(!Array.isArray(rows)||rows.length>5000) return send(res,400,{error:'Format impor tidak valid atau terlalu banyak baris (maksimal 5.000).'});
      let count=0;
      for(const row of rows){const r=validateRecord(row);if(typeof r==='string')continue;
        const vals=[user.id,r.period,...fields.map(f=>r[f])];
        const placeholders=vals.map((_,i)=>`$${i+1}`).join(',');
        await db().query(`INSERT INTO financial_records(user_id,period,${fields.join(',')}) VALUES(${placeholders}) ON CONFLICT(user_id,period) DO UPDATE SET ${fields.map(f=>`${f}=EXCLUDED.${f}`).join(',')}`,vals); count++;
      }
      return send(res,200,{ok:true,count});
    }
    return send(res,404,{error:'Endpoint tidak ditemukan.'});
  } catch (e) {
    console.error('FINSIGHT API:', e);
    return send(res,500,{error:e.message || 'Terjadi kesalahan server.'});
  }
};
