// 수행평가 점수 관리 (교사 화면 '점수 관리' 탭)
// - 평가 항목(이름·만점)과 학생별 점수를 scores/에 저장한다. 학생 이름은 저장하지 않는다.
// - NEIS '수행평가 파일일괄등록' 양식 CSV를 불러오면 항목과 점수를 가져오고,
//   그 파일(이름 포함)은 이 브라우저 메모리에만 두었다가 내보낼 때 점수만 바꿔 같은 양식으로 돌려준다.
import { db, ref, update, set, onValue, serverTimestamp } from './firebase.js';
import { isValidSid, classOf, toast, confirmDialog, escapeHtml } from './common.js';

const $ = id => document.getElementById(id);
const sortClass = (a, b) => a.localeCompare(b, 'ko', { numeric: true });
export const MAX_ITEMS = 10;

let meta = { subject: '', items: [], published: false };
let scores = {};     // { sid: { 0: 20, 1: 30, ... } }
let roster = {};
let selClass = '';
let template = null; // 불러온 양식 CSV { name, header, rows, bom, cols:{cls,no,name}, itemCols:[], grade }
let unsubs = [];
let started = false;

// ----- 구독 -----
export function start() {
  if (started) return;
  started = true;
  renderAll();
  unsubs.push(onValue(ref(db, 'scores/meta'), s => {
    const v = s.val() || {};
    meta = { subject: v.subject || '', items: toList(v.items).filter(Boolean), published: v.published === true };
    renderAll();
  }, err => { console.error(err); toast('점수 설정을 읽지 못했어요. 보안 규칙을 확인해 주세요.', 5000); }));
  unsubs.push(onValue(ref(db, 'scores/students'), s => { scores = s.val() || {}; renderTable(); },
    err => console.error(err)));
}
export function stop() { while (unsubs.length) unsubs.pop()(); started = false; }
export function setRoster(r) { roster = r || {}; if (started) renderTable(); }

// Firebase는 0,1,2… 키를 배열로 돌려줄 수 있다 → 배열로 맞춘다
function toList(v) { if (!v) return []; return Array.isArray(v) ? v : Object.keys(v).sort((a, b) => a - b).map(k => v[k]); }
function scoreOf(sid, i) { const s = scores[sid]; if (!s) return null; const v = Array.isArray(s) ? s[i] : s[i]; return typeof v === 'number' ? v : null; }
function totalOf(sid) {
  let t = 0, any = false;
  meta.items.forEach((_, i) => { const v = scoreOf(sid, i); if (v != null) { t += v; any = true; } });
  return any ? t : null;
}
const fmt = v => (v == null ? '' : String(Math.round(v * 100) / 100));

// ----- 렌더링 -----
function renderAll() { renderMeta(); renderTable(); }

function renderMeta() {
  $('scSubject').value = document.activeElement === $('scSubject') ? $('scSubject').value : meta.subject;
  $('scPublish').checked = meta.published;
  $('scPublishState').textContent = meta.published ? '학생이 대기 화면에서 점수를 볼 수 있어요' : '학생에게 보이지 않아요';
  $('scPublishState').className = 'badge ' + (meta.published ? 'ok' : '');
  const maxSum = meta.items.reduce((a, it) => a + (Number(it.max) || 0), 0);
  $('scItems').innerHTML = meta.items.length ? meta.items.map((it, i) => `
    <li data-i="${i}">
      <label class="sr-only" for="scName${i}">항목 ${i + 1} 이름</label>
      <input type="text" id="scName${i}" class="sc-name" value="${escapeHtml(it.name)}" maxlength="60">
      <label class="sc-max">만점 <input type="number" class="sc-maxv" min="1" max="1000" step="1" value="${Number(it.max) || 0}" aria-label="항목 ${i + 1} 만점"></label>
      <button type="button" class="chip-del" data-del-item="${i}" aria-label="항목 ${i + 1} 삭제">×</button>
    </li>`).join('') : '<li class="muted small">평가 항목이 없어요. 양식 CSV를 불러오거나 항목을 추가해 주세요.</li>';
  $('scItemSum').textContent = meta.items.length ? `${meta.items.length}개 항목 · 합계 ${maxSum}점` : '';
  $('scAddItem').disabled = meta.items.length >= MAX_ITEMS;
  $('scTemplate').textContent = template
    ? `불러온 양식: ${template.name} (${template.rows.length}행 · 학생 이름은 이 브라우저에만 있어요)`
    : '양식을 불러오지 않았어요. 내보내면 성명 칸이 비어 있어요.';
}

function allSids() {
  const set = new Set([...Object.keys(roster), ...Object.keys(scores)]);
  return [...set].filter(isValidSid).sort();
}
const clsOf = sid => (roster[sid] && roster[sid].classId) || classOf(sid);

function renderTable() {
  const sids = allSids();
  const classes = [...new Set(sids.map(clsOf))].sort(sortClass);
  if (selClass && !classes.includes(selClass)) selClass = '';
  const sel = $('scClass');
  const key = classes.join('|');
  if (sel.dataset.key !== key) {
    sel.innerHTML = '<option value="">전체</option>' + classes.map(c => `<option value="${c}">${c}반</option>`).join('');
    sel.dataset.key = key;
  }
  sel.value = selClass;
  const rows = selClass ? sids.filter(s => clsOf(s) === selClass) : sids;
  const items = meta.items;
  const filled = rows.filter(s => totalOf(s) != null).length;
  $('scCount').textContent = rows.length ? `${rows.length}명 · 점수 입력 ${filled}명` : '';

  if (!items.length) { $('scTable').innerHTML = '<p class="empty-note">먼저 평가 항목을 정해 주세요.</p>'; return; }
  if (!rows.length) { $('scTable').innerHTML = '<p class="empty-note">학생이 없어요. 명단 관리에서 학생을 추가하거나 양식 CSV를 불러오세요.</p>'; return; }

  // 입력 중인 칸이 있으면 포커스를 다시 맞춰 준다
  const act = document.activeElement;
  const focusKey = act && act.dataset && act.dataset.sid ? `${act.dataset.sid}:${act.dataset.i}` : null;

  $('scTable').innerHTML = `<div class="table-wrap"><table class="rtable sc-table">
    <thead><tr><th>학번</th>${items.map(it => `<th class="num">${escapeHtml(it.name)}<span class="muted small"> /${Number(it.max) || 0}</span></th>`).join('')}<th class="num">합계</th></tr></thead>
    <tbody>${rows.map(sid => {
      const t = totalOf(sid);
      return `<tr><td>${sid}${roster[sid] ? '' : ' <span class="badge warn" title="명단에 없는 학번이라 학생이 로그인할 수 없어요">명단 없음</span>'}</td>
        ${items.map((it, i) => `<td class="num"><input type="number" class="sc-in" inputmode="decimal" min="0" max="${Number(it.max) || 0}" step="any"
          data-sid="${sid}" data-i="${i}" value="${fmt(scoreOf(sid, i))}" aria-label="${sid} ${escapeHtml(it.name)}"></td>`).join('')}
        <td class="num"><b>${t == null ? '-' : fmt(t)}</b></td></tr>`;
    }).join('')}</tbody></table></div>`;

  if (focusKey) {
    const [s, i] = focusKey.split(':');
    const el = $('scTable').querySelector(`input[data-sid="${s}"][data-i="${i}"]`);
    if (el) { const v = act.value; el.focus(); el.value = v; }
  }
}

// ----- 점수 입력 -----
async function saveCell(input) {
  const sid = input.dataset.sid, i = Number(input.dataset.i);
  const max = Number(meta.items[i] && meta.items[i].max) || 0;
  const raw = input.value.trim();
  let v = null;
  if (raw !== '') {
    v = Number(raw);
    if (!Number.isFinite(v) || v < 0 || v > max) {
      input.classList.add('bad');
      toast(`${sid}: 0~${max} 사이로 입력해 주세요.`);
      input.value = fmt(scoreOf(sid, i));
      setTimeout(() => input.classList.remove('bad'), 1200);
      return;
    }
  }
  if (v === scoreOf(sid, i)) return;
  try {
    await update(ref(db, `scores/students/${sid}`), { [i]: v, updatedAt: serverTimestamp() });
  } catch (e) { console.error(e); toast('저장하지 못했어요. 인터넷 연결을 확인해 주세요.'); }
}

$('scTable').addEventListener('change', e => { if (e.target.matches('.sc-in')) saveCell(e.target); });
$('scTable').addEventListener('keydown', e => {
  if (!e.target.matches('.sc-in') || e.key !== 'Enter') return;
  e.preventDefault();
  // 엔터: 같은 항목의 다음(쉬프트+엔터는 이전) 학생으로 이동
  const col = [...$('scTable').querySelectorAll(`.sc-in[data-i="${e.target.dataset.i}"]`)];
  const next = col[col.indexOf(e.target) + (e.shiftKey ? -1 : 1)];
  e.target.blur();
  if (next) { next.focus(); next.select(); }
});
$('scClass').addEventListener('change', e => { selClass = e.target.value; renderTable(); });

// ----- 항목 설정 -----
async function saveMeta(patch) {
  try { await update(ref(db, 'scores/meta'), { ...patch, updatedAt: serverTimestamp() }); }
  catch (e) { console.error(e); toast('저장하지 못했어요.'); }
}
$('scSubject').addEventListener('change', e => saveMeta({ subject: e.target.value.trim().slice(0, 60) }));
$('scItems').addEventListener('change', e => {
  const li = e.target.closest('li[data-i]');
  if (!li) return;
  const i = Number(li.dataset.i);
  if (e.target.matches('.sc-name')) {
    const name = e.target.value.trim().slice(0, 60);
    if (!name) { e.target.value = meta.items[i].name; return toast('항목 이름을 비울 수 없어요.'); }
    saveMeta({ [`items/${i}/name`]: name });
  }
  if (e.target.matches('.sc-maxv')) {
    const max = Math.round(Number(e.target.value));
    if (!(max >= 1 && max <= 1000)) { e.target.value = meta.items[i].max; return toast('만점은 1~1000 사이로 정해 주세요.'); }
    saveMeta({ [`items/${i}/max`]: max });
  }
});
$('scItems').addEventListener('click', async e => {
  const b = e.target.closest('[data-del-item]');
  if (!b) return;
  const i = Number(b.dataset.delItem);
  const ok = await confirmDialog({
    title: `‘${meta.items[i].name}’ 항목 삭제`,
    body: '이 항목과 모든 학생의 이 항목 점수가 지워져요. 뒤 항목의 점수는 한 칸씩 앞으로 옮겨져요.',
    ok: '삭제', danger: true,
  });
  if (!ok) return;
  const items = meta.items.filter((_, k) => k !== i);
  const patch = { 'scores/meta/items': items, 'scores/meta/updatedAt': serverTimestamp() };
  for (const sid of Object.keys(scores)) {
    const vals = meta.items.map((_, k) => scoreOf(sid, k)).filter((_, k) => k !== i);
    const obj = {};
    vals.forEach((v, k) => { if (v != null) obj[k] = v; });
    patch[`scores/students/${sid}`] = Object.keys(obj).length ? { ...obj, updatedAt: serverTimestamp() } : null;
  }
  try { await update(ref(db), patch); toast('항목을 삭제했어요.'); } catch (err) { console.error(err); toast('삭제하지 못했어요.'); }
});
$('scAddItem').addEventListener('click', () => {
  if (meta.items.length >= MAX_ITEMS) return;
  saveMeta({ [`items/${meta.items.length}`]: { name: `평가 ${meta.items.length + 1}`, max: 20 } });
});
$('scPublish').addEventListener('change', async e => {
  const on = e.target.checked;
  if (on && !meta.items.length) { e.target.checked = false; return toast('평가 항목을 먼저 정해 주세요.'); }
  await saveMeta({ published: on });
  toast(on ? '학생 화면에 ‘나의 수행평가 점수 확인하기’ 버튼이 나타나요.' : '학생에게 점수를 숨겼어요.');
});

// ----- CSV 읽기 -----
function parseCsv(text) {
  const bom = text.charCodeAt(0) === 0xFEFF;
  if (bom) text = text.slice(1);
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return { bom, rows: rows.filter(r => r.some(x => x.trim() !== '')) };
}
async function readText(file) {
  const buf = await file.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch { return new TextDecoder('euc-kr').decode(buf); } // 엑셀에서 'CSV(쉼표로 분리)'로 저장한 파일
}
const ITEM_RE = /^(.+?)\s*\/\s*만점\s*\(\s*([\d.]+)\s*\)\s*\/\s*점수$/;

function readTemplate(name, text) {
  const { bom, rows } = parseCsv(text);
  if (rows.length < 1) throw new Error('빈 파일이에요.');
  const header = rows[0].map(h => h.trim());
  const find = re => header.findIndex(h => re.test(h));
  const cols = { subject: find(/^과목$/), cls: find(/^반$/), no: find(/^번호$/), name: find(/^성명$|^이름$/), sid: find(/^학번$/) };
  const itemCols = [];
  header.forEach((h, i) => { const m = h.match(ITEM_RE); if (m) itemCols.push({ col: i, name: m[1].trim(), max: Number(m[2]) }); });
  if (!itemCols.length) throw new Error('‘항목/만점(20)/점수’ 형식의 열을 찾지 못했어요.');
  if (cols.sid < 0 && (cols.cls < 0 || cols.no < 0)) throw new Error('‘반’과 ‘번호’ 열(또는 ‘학번’ 열)이 필요해요.');
  const gm = name.match(/([1-3])\s*학년/);
  return { name, header, rows: rows.slice(1), bom, cols, itemCols, grade: gm ? Number(gm[1]) : 0,
    subject: cols.subject >= 0 && rows[1] ? (rows[1][cols.subject] || '').trim() : '' };
}
function sidOfRow(t, r, grade) {
  if (t.cols.sid >= 0) return String(r[t.cols.sid] || '').trim();
  const c = Number(String(r[t.cols.cls] || '').replace(/\D/g, '')), n = Number(String(r[t.cols.no] || '').replace(/\D/g, ''));
  if (!c || !n) return '';
  return `${grade}${String(c).padStart(2, '0')}${String(n).padStart(2, '0')}`;
}

// ----- 가져오기 -----
$('scImportBtn').addEventListener('click', () => $('scFile').click());
$('scFile').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let t;
  try { t = readTemplate(file.name, await readText(file)); }
  catch (err) { console.error(err); return toast(`불러오지 못했어요: ${err.message}`, 5000); }
  openImport(t);
});

function importSummary(t, grade) {
  const out = { ok: [], bad: [], notRoster: [] };
  for (const r of t.rows) {
    const sid = sidOfRow(t, r, grade);
    if (!isValidSid(sid)) { out.bad.push(r); continue; }
    out.ok.push({ sid, r });
    if (!roster[sid]) out.notRoster.push(sid);
  }
  return out;
}

function openImport(t) {
  const dlg = $('scImport');
  const body = $('scImportBody');
  const sameItems = meta.items.length === t.itemCols.length && meta.items.every((it, i) => it.name === t.itemCols[i].name && Number(it.max) === t.itemCols[i].max);
  const draw = () => {
    const grade = Number($('scGrade') ? $('scGrade').value : t.grade) || t.grade;
    const s = importSummary(t, grade);
    const withScores = t.rows.some(r => t.itemCols.some(c => String(r[c.col] || '').trim() !== ''));
    body.innerHTML = `
      <p class="small muted">${escapeHtml(t.name)}</p>
      <div class="d-grid">
        <div>과목<b>${escapeHtml(t.subject || '-')}</b></div>
        <div>학생 행<b>${t.rows.length}</b></div>
        <div>명단에 있는 학생<b>${s.ok.length - s.notRoster.length}</b></div>
      </div>
      ${t.cols.sid < 0 ? `<div class="field" style="margin-top:12px"><label class="field-label" for="scGrade">학년 <span class="small muted">(양식에 학년이 없어서 학번을 만들 때 써요)</span></label>
        <select id="scGrade">${[1, 2, 3].map(g => `<option ${g === (grade || 2) ? 'selected' : ''}>${g}</option>`).join('')}</select></div>` : ''}
      <h3 style="margin:14px 0 6px;font-size:1rem">평가 항목 ${sameItems ? '<span class="badge ok">지금 항목과 같아요</span>' : '<span class="badge warn">지금 항목을 이것으로 바꿔요</span>'}</h3>
      <ul class="sc-preview">${t.itemCols.map(c => `<li>${escapeHtml(c.name)} <span class="muted">/ ${c.max}점</span></li>`).join('')}</ul>
      ${s.notRoster.length ? `<p class="notice small">명단에 없는 학번 ${s.notRoster.length}명: ${s.notRoster.slice(0, 10).join(', ')}${s.notRoster.length > 10 ? ' …' : ''}<br>점수는 저장되지만, 명단에 추가해야 학생이 로그인해서 볼 수 있어요.</p>` : ''}
      ${s.bad.length ? `<p class="notice small">학번을 만들 수 없는 행 ${s.bad.length}개는 건너뛰어요.</p>` : ''}
      <label class="tool check" style="margin-top:10px"><input type="checkbox" id="scWithScores" ${withScores ? 'checked' : ''}> 파일에 있는 점수도 함께 가져오기 (같은 학생의 기존 점수를 덮어써요)</label>
      ${!sameItems && Object.keys(scores).length ? '<p class="small" style="color:#b42318">항목이 바뀌면 기존 점수는 같은 순서의 새 항목 점수로 남아요. 다르게 쓰던 항목이라면 점수를 함께 가져오세요.</p>' : ''}`;
    const g = $('scGrade');
    if (g) g.onchange = draw;
  };
  draw();
  $('scImportOk').onclick = async () => {
    const grade = Number($('scGrade') ? $('scGrade').value : t.grade) || 2;
    const withScores = $('scWithScores').checked;
    const s = importSummary(t, grade);
    const patch = {
      'scores/meta/items': t.itemCols.map(c => ({ name: c.name.slice(0, 60), max: c.max })),
      'scores/meta/updatedAt': serverTimestamp(),
    };
    if (t.subject) patch['scores/meta/subject'] = t.subject.slice(0, 60);
    let bad = 0;
    if (withScores) {
      for (const { sid, r } of s.ok) {
        const obj = {};
        t.itemCols.forEach((c, i) => {
          const raw = String(r[c.col] || '').trim();
          if (raw === '') return;
          const v = Number(raw);
          if (Number.isFinite(v) && v >= 0 && v <= c.max) obj[i] = v; else bad++;
        });
        patch[`scores/students/${sid}`] = Object.keys(obj).length ? { ...obj, updatedAt: serverTimestamp() } : null;
      }
    }
    $('scImportOk').disabled = true;
    try {
      await update(ref(db), patch);
      template = { ...t, grade };
      dlg.close();
      toast(`양식을 불러왔어요.${withScores ? ` ${s.ok.length}명의 점수를 넣었어요.` : ''}${bad ? ` 범위를 벗어난 점수 ${bad}개는 비워 두었어요.` : ''}`, 4500);
      renderMeta();
    } catch (err) { console.error(err); toast('저장하지 못했어요. 보안 규칙을 확인해 주세요.', 5000); }
    finally { $('scImportOk').disabled = false; }
  };
  dlg.showModal();
}
$('scImportCancel').addEventListener('click', () => $('scImport').close());

// ----- 내보내기 -----
const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
$('scExportBtn').addEventListener('click', () => {
  const items = meta.items;
  if (!items.length) return toast('평가 항목이 없어요.');
  const itemHead = items.map(it => `${it.name}/만점(${Number(it.max) || 0})/점수`);
  let lines, fname;
  if (template) {
    // 불러온 양식 그대로: 행 순서와 이름은 그대로 두고 점수 열만 지금 값으로 바꾼다
    const header = [...template.header];
    const map = items.map((it, i) => template.itemCols[i] ? template.itemCols[i].col : -1);
    items.forEach((_, i) => { if (map[i] >= 0) header[map[i]] = itemHead[i]; });
    lines = [header, ...template.rows.map(r => {
      const out = header.map((_, k) => r[k] ?? '');
      const sid = sidOfRow(template, r, template.grade);
      items.forEach((_, i) => { if (map[i] >= 0) out[map[i]] = fmt(scoreOf(sid, i)); });
      return out;
    })];
    fname = template.name.replace(/\.csv$/i, '') + '_점수입력.csv';
    if (items.length > template.itemCols.length) toast('양식에 없는 항목은 내보내지 않았어요.', 4000);
  } else {
    const sids = allSids().filter(s => !selClass || clsOf(s) === selClass);
    lines = [['과목', '반', '번호', '성명', ...itemHead], ...sids.map(sid =>
      [meta.subject, String(Number(sid.slice(1, 3))), String(Number(sid.slice(3))), '', ...items.map((_, i) => fmt(scoreOf(sid, i)))])];
    fname = `수행평가_점수_${selClass ? selClass + '반' : '전체'}.csv`;
  }
  download(fname, '﻿' + lines.map(l => l.map(q).join(',')).join('\r\n') + '\r\n');
  toast(template ? '양식에 점수를 채워 내보냈어요.' : '내보냈어요. 성명 칸은 비어 있어요 (양식을 불러오면 이름이 채워져요).', 4000);
});
