async function analyzeActiveTab(keywordInput, forcedTabId) {
  let tabId = forcedTabId;
  if (!tabId) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error('No active tab');
    tabId = tab.id;
  }

// ===== Settings: API Key Management =====
async function getOpenAIKey() {
  try {
    const { openai_key } = await chrome.storage.local.get('openai_key');
    return openai_key || '';
  } catch {
    return '';
  }
}

async function setOpenAIKey(key) {
  await chrome.storage.local.set({ openai_key: key || '' });
}

async function clearOpenAIKey() {
  await chrome.storage.local.remove('openai_key');
}

function setupSettingsUI() {
  const input = document.getElementById('openai-key');
  const save = document.getElementById('save-key');
  const clear = document.getElementById('clear-key');
  const status = document.getElementById('key-status');
  if (!input || !save || !clear) return;
  getOpenAIKey().then((key) => {
    input.value = key ? '••••-stored-••••' : '';
    status.textContent = key ? 'Key is stored locally' : 'No key saved';
  });
  save.onclick = async () => {
    const raw = (input.value || '').trim();
    if (!raw || raw.includes('stored')) {
      status.textContent = 'Enter a valid key starting with sk-';
      return;
    }
    await setOpenAIKey(raw);
    input.value = '••••-stored-••••';
    status.textContent = 'Saved';
  };
  clear.onclick = async () => {
    await clearOpenAIKey();
    input.value = '';
    status.textContent = 'Cleared';
  };
}

// ===== Factual Mistakes (ChatGPT) =====
function setFactsSpinner(visible) {
  const sp = document.getElementById('facts-spinner');
  if (sp) sp.style.visibility = visible ? 'visible' : 'hidden';
}

function renderFactsStatus(msg, type = 'info') {
  const s = document.getElementById('facts-status');
  if (!s) return;
  s.textContent = msg || '';
  if (type) s.setAttribute('data-type', type);
}

function formatFacts(text) {
  const esc = (s) => (s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const lines = (text || '').split(/\r?\n/);
  let html = '';
  let inList = false;
  const flushPara = (buf) => {
    const t = buf.join(' ').trim();
    if (t) html += `<p>${t}</p>`;
    buf.length = 0;
  };
  const paraBuf = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { flushPara(paraBuf); if (inList) { html += '</ul>'; inList = false; } continue; }
    const m = line.match(/^[-*]\s+(.*)$/);
    if (m) {
      flushPara(paraBuf);
      if (!inList) { html += '<ul>'; inList = true; }
      html += `<li>${esc(m[1])}</li>`;
      continue;
    }
    // Highlight common labels
    const labeled = line.replace(/^(Excerpt|Why it may be incorrect|Suggested correction|Sources?):\s*/i, (all, lab) => `<strong class="label">${esc(lab)}:</strong> `);
    paraBuf.push(esc(labeled));
  }
  flushPara(paraBuf);
  if (inList) html += '</ul>';
  return html || '<p>No findings.</p>';
}

function renderFactsResult(text) {
  const r = document.getElementById('facts-result');
  if (!r) return;
  const trimmed = (text || '').trim();
  if (!trimmed) {
    r.classList.add('empty');
    r.innerHTML = 'No output yet.';
    return;
  }
  r.classList.remove('empty');
  r.innerHTML = formatFacts(trimmed);
}

// Try to parse AI output into structured findings and render a table
function parseFacts(text) {
  const blocks = (text || '')
    .replace(/\r/g, '')
    .split(/\n{2,}/)
    .map(b => b.trim())
    .filter(Boolean);
  const take = (src, re) => {
    const m = src.match(re);
    return m ? m[1].trim() : '';
  };
  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  const findings = [];
  for (const b of blocks) {
    const excerpt = take(b, /^(?:Excerpt|Quote|Claim)\s*:\s*([\s\S]*?)(?=\n\w|$)/i) || '';
    const why = take(b, /^(?:Why[^:]*incorrect|Issue|Problem)\s*:\s*([\s\S]*?)(?=\n\w|$)/i) || '';
    const suggest = take(b, /^(?:Suggested[^:]*|Fix|Correction)\s*:\s*([\s\S]*?)(?=\n\w|$)/i) || '';
    // Sources: collect URLs in the block or in a Sources: section
    const srcSection = take(b, /^(?:Sources?)\s*:\s*([\s\S]*?)(?=\n\w|$)/i);
    const urlRe = /\bhttps?:\/\/[^\s)]+/gi;
    const urls = Array.from((srcSection || b).matchAll(urlRe)).map(m => m[0]);
    if (excerpt || why || suggest || urls.length) {
      findings.push({
        excerpt: norm(excerpt) || '',
        why: norm(why) || '',
        suggest: norm(suggest) || '',
        sources: Array.from(new Set(urls)).slice(0, 6)
      });
    }
  }
  return findings;
}

function renderFactsTable(findings) {
  const r = document.getElementById('facts-result');
  if (!r) return false;
  if (!findings || !findings.length) return false;
  const esc = (s) => (s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const linkify = (s) => (s || '').replace(/\bhttps?:\/\/[^\s)]+/gi, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
  let html = '';
  html += '<table class="facts-table">';
  html += '<thead><tr>'+
          '<th class="col-excerpt">Excerpt</th>'+
          '<th class="col-why">Why it may be incorrect</th>'+
          '<th class="col-suggest">Suggestion / Sources</th>'+
          '</tr></thead><tbody>';
  for (const f of findings) {
    const srcList = f.sources && f.sources.length
      ? '<ul class="src-list">' + f.sources.map(u => `<li><a href="${u}" target="_blank" rel="noopener">${u}</a></li>`).join('') + '</ul>'
      : '<div class="muted">No sources provided</div>';
    const suggest = f.suggest ? `<div>${linkify(esc(f.suggest))}</div>` : '';
    html += '<tr>'+
            `<td><div class="mono">${esc(f.excerpt || '(not provided)')}</div></td>`+
            `<td>${linkify(esc(f.why || '(not provided)'))}</td>`+
            `<td>${suggest}${srcList}</td>`+
            '</tr>';
  }
  html += '</tbody></table>';
  r.classList.remove('empty');
  r.innerHTML = html;
  return true;
}

async function runFactualMistakesCheck(visibleText, pageUrl) {
  renderFactsStatus('', 'info');
  renderFactsResult('');
  setFactsSpinner(false);
  const key = await getOpenAIKey();
  if (!key) {
    renderFactsStatus('Add your API key in Settings to run the check.', 'info');
    return;
  }
  const btn = document.getElementById('facts-run');
  if (btn) btn.disabled = true;
  renderFactsStatus('Analyzing...', 'info');
  setFactsSpinner(true);
  try {
    const content = (visibleText || '').slice(0, 20000); // limit payload
    const prompt = `You are a fact-checking assistant. Analyze the provided webpage content for factual mistakes, outdated or misleading claims, and potential inaccuracies. For each finding, provide:\n- The excerpt (short)\n- Why it may be incorrect\n- Suggested correction or reputable sources to verify.\nFocus on objective facts, not opinions. Page URL: ${pageUrl}\n\nCONTENT:\n${content}`;
    const resp = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${key}`
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: 'You are a precise and cautious fact-checking assistant.' },
          { role: 'user', content: prompt }
        ],
        temperature: 0.2,
        max_tokens: 800
      })
    });
    if (!resp.ok) {
      const t = await resp.text();
      throw new Error(`API error ${resp.status}: ${t}`);
    }
    const data = await resp.json();
    const out = data?.choices?.[0]?.message?.content || 'No findings.';
    const parsed = parseFacts(out);
    if (!renderFactsTable(parsed)) {
      renderFactsResult(out);
    }
    renderFactsStatus('Done', 'ok');
  } catch (e) {
    console.error(e);
    renderFactsStatus('Error running check', 'error');
    renderFactsResult(String(e?.message || e));
  } finally {
    if (btn) btn.disabled = false;
    setFactsSpinner(false);
  }
}

  // Expose helpers globally for use outside this function
  // Note: defined here for minimal changes; alternatively move helpers to top-level scope.
  window.classifyOutbound = classifyOutbound;
  window.renderOutboundView = renderOutboundView;
  window.internalSuggestions = internalSuggestions;
  window.renderInternalView = renderInternalView;
  window.checkBrokenLinks = checkBrokenLinks;
  window.renderBrokenView = renderBrokenView;
  window.highlightBrokenOnPage = highlightBrokenOnPage;
  // Settings & Facts
  window.getOpenAIKey = getOpenAIKey;
  window.setupSettingsUI = setupSettingsUI;
  window.runFactualMistakesCheck = runFactualMistakesCheck;

// -------- New: Link analysis helpers --------
function classifyOutbound(anchors, pageHost) {
  const external = anchors.filter(a => a.isExternal);
  let nofollow = 0, sponsored = 0, ugc = 0, dofollow = 0;
  const list = [];
  for (const a of external) {
    const rel = a.rel || '';
    const flags = {
      nofollow: /\bnofollow\b/.test(rel),
      sponsored: /\bsponsored\b/.test(rel),
      ugc: /\bugc\b/.test(rel)
    };
    let type = 'dofollow';
    if (flags.nofollow) type = 'nofollow';
    else if (flags.sponsored) type = 'sponsored';
    else if (flags.ugc) type = 'ugc';
    switch (type) {
      case 'nofollow': nofollow++; break;
      case 'sponsored': sponsored++; break;
      case 'ugc': ugc++; break;
      default: dofollow++; break;
    }
    list.push({ ...a, type });
  }
  return { counts: { total: external.length, nofollow, sponsored, ugc, dofollow }, list };
}

function renderOutboundView(outbound) {
  document.getElementById('ext-total').textContent = outbound.counts.total.toString();
  document.getElementById('ext-nofollow').textContent = outbound.counts.nofollow.toString();
  document.getElementById('ext-sponsored').textContent = outbound.counts.sponsored.toString();
  document.getElementById('ext-ugc').textContent = outbound.counts.ugc.toString();
  document.getElementById('ext-dofollow').textContent = outbound.counts.dofollow.toString();
  const ul = document.getElementById('outbound-list');
  ul.innerHTML = '';
  for (const a of outbound.list.slice(0, 300)) {
    const li = document.createElement('li');
    const href = a.absolute || a.href || '';
    const trimmed = href.length > 120 ? href.slice(0, 117) + '...' : href;
    li.innerHTML = `<span class="chip">${a.type}</span> <span class="mono">${trimmed}</span> — ${a.text ? a.text : '<em>(no text)</em>'}`;
    ul.appendChild(li);
  }
}

function internalSuggestions(visibleText, anchors) {
  // Build a simple term frequency map from visible text
  const words = (visibleText || '').toLowerCase().match(/[a-z0-9']{3,}/g) || [];
  const tf = new Map();
  for (const w of words) tf.set(w, (tf.get(w) || 0) + 1);
  const internal = anchors.filter(a => !a.isExternal);
  const scores = [];
  for (const a of internal) {
    const text = (a.text || '').toLowerCase();
    const tokens = text.match(/[a-z0-9']{3,}/g) || [];
    let score = 0;
    for (const t of tokens) score += (tf.get(t) || 0);
    scores.push({ ...a, score });
  }
  // Deduplicate by absolute URL, keep the best score
  const byUrl = new Map();
  for (const s of scores) {
    const key = s.absolute || s.href;
    if (!key) continue;
    const cur = byUrl.get(key);
    if (!cur || s.score > cur.score) byUrl.set(key, s);
  }
  const ranked = Array.from(byUrl.values()).sort((a, b) => b.score - a.score);
  return ranked;
}

function renderInternalView(suggestions) {
  const summary = document.getElementById('internal-summary');
  const ul = document.getElementById('internal-suggestions');
  ul.innerHTML = '';
  const top = suggestions.slice(0, 50);
  summary.textContent = `Suggestions: ${top.length}`;
  for (const s of top) {
    const href = s.absolute || s.href || '';
    const trimmed = href.length > 120 ? href.slice(0, 117) + '...' : href;
    const li = document.createElement('li');
    li.innerHTML = `<span class="mono">${trimmed}</span> — score: ${s.score} — ${s.text || '<em>(no text)</em>'}`;
    ul.appendChild(li);
  }
}

async function checkBrokenLinks(anchorItems, onProgress, pageUrl) {
  const stripHash = (u) => {
    try { const x = new URL(u); x.hash = ''; return x.toString(); } catch { return (u || '').split('#')[0]; }
  };
  const baseNoHash = stripHash(pageUrl || '');
  // Filter to http/https only; others are ignored (tel:, mailto:, whatsapp:, sms:, javascript:, etc.)
  const checkable = anchorItems.filter(a => {
    const abs = a.absolute || a.href || '';
    if (!/^https?:/i.test(abs)) return false;
    // Ignore same-page fragment links
    const noHash = stripHash(abs);
    if (baseNoHash && noHash === baseNoHash && (abs.includes('#') || (a.href || '').startsWith('#'))) return false;
    return true;
  });
  const ignored = anchorItems.length - checkable.length;

  // Throttled fetch checker with HEAD then GET fallback
  const results = [];
  const concurrency = 8;
  let checked = 0;
  const urls = checkable.map((a, i) => ({ i, url: a.absolute || a.href || '', index: a.index }));

  async function probe(url) {
    const timeoutMs = 12000;
    const tryFetch = async (method) => {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), timeoutMs);
      try {
        const res = await fetch(url, { method, redirect: 'follow', signal: ac.signal, mode: 'cors' });
        clearTimeout(t);
        return res;
      } catch (e) {
        clearTimeout(t);
        throw e;
      }
    };
    try {
      let res = await tryFetch('HEAD');
      if (!res.ok || res.status >= 400) {
        res = await tryFetch('GET');
      }
      return res.status;
    } catch (e) {
      return 0; // treat network error as broken
    }
  }

  let cursor = 0;
  async function worker() {
    while (cursor < urls.length) {
      const my = cursor++;
      const { url, index } = urls[my];
      if (!/^https?:/i.test(url)) {
        results[my] = { url, status: 0, index };
        checked++;
        onProgress?.(checked);
        continue;
      }
      const status = await probe(url);
      results[my] = { url, status, index };
      checked++;
      onProgress?.(checked);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, () => worker()));
  const broken = results
    .map((r, idx) => ({ ...r, anchor: checkable[idx] }))
    .filter(r => !r.status || r.status >= 400);
  return { checked, broken, ignored };
}

function renderBrokenView(total, checked, broken, ignored = 0) {
  document.getElementById('links-total').textContent = total.toString();
  document.getElementById('links-checked').textContent = checked.toString();
  document.getElementById('links-broken').textContent = broken.length.toString();
  const ign = document.getElementById('links-ignored');
  if (ign) ign.textContent = ignored.toString();
  const ul = document.getElementById('broken-list');
  ul.innerHTML = '';
  for (const b of broken.slice(0, 300)) {
    const href = b.url || '';
    const trimmed = href.length > 120 ? href.slice(0, 117) + '...' : href;
    const li = document.createElement('li');
    li.innerHTML = `<span class="chip">${b.status || 'ERR'}</span> <span class="mono">${trimmed}</span> — ${b.anchor?.text || '<em>(no text)</em>'}`;
    ul.appendChild(li);
  }
}

async function highlightBrokenOnPage(tabId, broken) {
  const indices = broken.map(b => b.anchor?.index).filter((n) => typeof n === 'number');
  if (!indices.length) return;
  await chrome.scripting.executeScript({
    target: { tabId },
    func: (idxs) => {
      const anchors = Array.from(document.querySelectorAll('a[href]'));
      for (const i of idxs) {
        const a = anchors[i];
        if (!a) continue;
        a.style.outline = '2px solid #ef4444';
        a.style.outlineOffset = '2px';
        a.title = (a.title || '') + ' [Broken link]';
      }
      alert(`Highlighted ${idxs.length} broken link(s) on this page.`);
    },
    args: [indices]
  });
}

  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (keyword) => {
      function getMetaContent(selector) {
        const el = document.querySelector(selector);
        return el ? (el.content || el.getAttribute('content') || el.getAttribute('href') || '') : '';
      }

      function collectOg() {
        const og = {};
        document.querySelectorAll('meta[property^="og:"]').forEach(m => {
          const prop = m.getAttribute('property');
          const val = m.getAttribute('content') || '';
          if (prop) og[prop] = val;
        });
        return og;
      }

      function getVisibleText(root) {
        // Grab visible text from body only, skipping scripts/styles/noscript
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
          acceptNode(node) {
            if (!node.nodeValue) return NodeFilter.FILTER_REJECT;
            const parent = node.parentElement;
            if (!parent) return NodeFilter.FILTER_REJECT;
            const tag = parent.tagName.toLowerCase();
            if (["script", "style", "noscript", "svg"].includes(tag)) return NodeFilter.FILTER_REJECT;
            const style = window.getComputedStyle(parent);
            if (style && (style.display === 'none' || style.visibility === 'hidden')) return NodeFilter.FILTER_REJECT;
            return NodeFilter.FILTER_ACCEPT;
          }
        });
        const chunks = [];
        while (walker.nextNode()) {
          chunks.push(walker.currentNode.nodeValue);
        }
        return chunks.join(' ');
      }

      function tokenize(text) {
        return (text || '')
          .toLowerCase()
          .replace(/[^a-z0-9\s\-']/g, ' ')
          .split(/\s+/)
          .filter(Boolean);
      }

      function syllableCount(word) {
        // Rough heuristic syllable counter
        word = word.toLowerCase();
        if (!word) return 0;
        if (word.length <= 3) return 1;
        const vowels = word.replace(/(?:e$)/, '').match(/[aeiouy]{1,2}/g);
        return Math.max(1, (vowels ? vowels.length : 0));
      }

      function fleschReadingEase(text) {
        const sentences = (text.match(/[.!?]+/g) || []).length || 1;
        const words = tokenize(text);
        const wordCount = Math.max(1, words.length);
        const syllables = words.reduce((sum, w) => sum + syllableCount(w), 0);
        const ASL = wordCount / sentences; // Average sentence length
        const ASW = syllables / wordCount; // Average syllables per word
        const score = 206.835 - (1.015 * ASL) - (84.6 * ASW);
        return Math.round(score * 10) / 10;
      }

      function buildHeadingTree() {
        const nodes = Array.from(document.body.querySelectorAll('h1, h2, h3, h4, h5, h6'));
        const items = nodes.map((h, idx) => ({
          tag: h.tagName.toLowerCase(),
          level: Number(h.tagName.substring(1)),
          text: h.textContent.trim(),
          index: idx
        }));

        const stats = {
          counts: { h1: 0, h2: 0, h3: 0, h4: 0, h5: 0, h6: 0 },
          duplicates: [],
          missingLevels: []
        };

        const texts = new Map();
        for (const it of items) {
          stats.counts['h' + it.level]++;
          if (texts.has(it.text)) {
            stats.duplicates.push({ text: it.text, firstIndex: texts.get(it.text), anotherIndex: it.index });
          } else if (it.text) {
            texts.set(it.text, it.index);
          }
        }

        // detect missing levels in sequence (e.g., h2 after h4)
        for (let i = 1; i < items.length; i++) {
          const prev = items[i - 1];
          const cur = items[i];
          if (cur.level > prev.level + 1) {
            for (let lvl = prev.level + 1; lvl < cur.level; lvl++) {
              if (!stats.missingLevels.includes(lvl)) stats.missingLevels.push(lvl);
            }
          }
        }

        // Build hierarchy as nested list
        const root = [];
        const stack = [];
        for (const it of items) {
          const node = { ...it, children: [] };
          while (stack.length && stack[stack.length - 1].level >= it.level) stack.pop();
          if (stack.length === 0) {
            root.push(node);
          } else {
            stack[stack.length - 1].children.push(node);
          }
          stack.push(node);
        }

        return { items, stats, tree: root };
      }

      function keywordStats(text, keyword) {
        const words = tokenize(text);
        const total = words.length;
        const key = (keyword || '').trim().toLowerCase();
        let count = 0;
        if (key) {
          const parts = key.split(/\s+/);
          for (let i = 0; i <= words.length - parts.length; i++) {
            let match = true;
            for (let j = 0; j < parts.length; j++) {
              if (words[i + j] !== parts[j]) { match = false; break; }
            }
            if (match) count++;
          }
        }
        const density = total ? (count / total) * 100 : 0;
        return { totalWords: total, keyword: key, count, density: Math.round(density * 100) / 100 };
      }

      const title = document.title || '';
      const description = getMetaContent('meta[name="description"]');
      const canonical = (document.querySelector('link[rel="canonical"]')?.href) || getMetaContent('link[rel="canonical"]');
      const robots = getMetaContent('meta[name="robots"]');
      const og = collectOg();

      const visible = getVisibleText(document.body);
      const wordCount = tokenize(visible).length;
      const flesch = fleschReadingEase(visible);
      const h = buildHeadingTree();

      const imgs = Array.from(document.images || []);
      const missingAlt = imgs
        .filter(img => !img.hasAttribute('alt') || (img.getAttribute('alt') || '').trim() === '')
        .map(img => ({ src: img.currentSrc || img.src || '', width: img.naturalWidth, height: img.naturalHeight }));

      const kw = keywordStats(visible, keyword);

      // Collect anchors
      const anchors = Array.from(document.querySelectorAll('a[href]'))
        .map((a, index) => {
          const abs = a.href;
          let isExternal = false;
          try {
            const u = new URL(abs, document.location.href);
            isExternal = u.host !== document.location.host;
          } catch (_) {}
          return {
            index,
            href: a.getAttribute('href') || '',
            absolute: abs || '',
            text: (a.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 200),
            rel: (a.getAttribute('rel') || '').toLowerCase(),
            target: a.getAttribute('target') || '',
            isExternal
          };
        });

      return {
        meta: { title, description, canonical, robots, og },
        headings: h,
        readability: { wordCount, flesch, keyword: kw },
        images: { total: imgs.length, missingAlt },
        links: { total: anchors.length, anchors },
        visibleText: visible,
        pageUrl: document.location.href
      };
    },
    args: [keywordInput || '']
  });

  return result;
}

function renderMeta(meta) {
  document.getElementById('meta-title').textContent = meta.title || '(none)';
  document.getElementById('meta-description').textContent = meta.description || '(none)';
  document.getElementById('meta-canonical').textContent = meta.canonical || '(none)';
  document.getElementById('meta-robots').textContent = meta.robots || '(none)';
  const ogWrap = document.getElementById('meta-og');
  ogWrap.innerHTML = '';
  const keys = Object.keys(meta.og || {});
  if (!keys.length) {
    const d = document.createElement('div');
    d.textContent = '(no og:* tags found)';
    ogWrap.appendChild(d);
  } else {
    for (const k of keys.sort()) {
      const d = document.createElement('div');
      d.innerHTML = `<strong>${k}</strong>: <span class="mono">${meta.og[k] || ''}</span>`;
      ogWrap.appendChild(d);
    }
  }
}

function renderHeadings(headings) {
  const summary = document.getElementById('heading-summary');
  const issuesWrap = document.getElementById('heading-issues');
  const c = headings.stats.counts;

  // Summary with badges
  summary.innerHTML = [
    `<span class="h-badge">H1: ${c.h1}</span>`,
    `<span class="h-badge">H2: ${c.h2}</span>`,
    `<span class="h-badge">H3: ${c.h3}</span>`,
    `<span class="h-badge">H4: ${c.h4}</span>`,
    `<span class="h-badge">H5: ${c.h5}</span>`,
    `<span class="h-badge">H6: ${c.h6}</span>`
  ].join(' ');

  // Issues
  const issues = [];
  if (c.h1 === 0) issues.push('<span class="issue-chip">Missing H1</span>');
  if (c.h1 > 1) issues.push('<span class="issue-chip">Multiple H1s</span>');
  if (headings.stats.missingLevels.length) {
    const missed = headings.stats.missingLevels.map(n => 'H' + n).join(', ');
    issues.push(`<span class="issue-chip">Skipped levels: ${missed}</span>`);
  }
  if (headings.stats.duplicates.length) {
    issues.push('<span class="issue-chip">Duplicate headings</span>');
  }
  issuesWrap.innerHTML = issues.join(' ');

  // Tree builder with collapsible nodes and scroll action
  const rootEl = document.getElementById('heading-tree');
  rootEl.innerHTML = '';

  function makeNode(n) {
    const li = document.createElement('li');
    const hasChildren = n.children && n.children.length;
    li.className = hasChildren ? '' : '';
    const node = document.createElement('div');
    node.className = 'node';
    if (hasChildren) {
      const caret = document.createElement('span');
      caret.className = 'caret';
      node.appendChild(caret);
      caret.addEventListener('click', () => {
        li.classList.toggle('collapsed');
      });
    } else {
      const spacer = document.createElement('span');
      spacer.style.width = '14px';
      spacer.style.display = 'inline-block';
      node.appendChild(spacer);
    }

    const tag = document.createElement('strong');
    tag.textContent = n.tag.toUpperCase();
    node.appendChild(tag);

    const text = document.createElement('span');
    text.className = 'mono';
    text.textContent = n.text || '(empty)';
    node.appendChild(text);

    const actions = document.createElement('div');
    actions.className = 'actions';
    const btn = document.createElement('button');
    btn.className = 'small';
    btn.textContent = 'Scroll';
    btn.title = 'Scroll to heading on page';
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const forcedId = getForcedTabIdFromUrl();
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: forcedId || (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id },
        args: [n.index],
        func: (idx) => {
          const nodes = Array.from(document.body.querySelectorAll('h1, h2, h3, h4, h5, h6'));
          const el = nodes[idx];
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el.style.transition = 'background-color .4s ease';
            const prev = el.style.backgroundColor;
            el.style.backgroundColor = 'rgba(37, 99, 235, 0.2)';
            setTimeout(() => { el.style.backgroundColor = prev; }, 800);
            return true;
          }
          return false;
        }
      });
    });
    actions.style.marginLeft = 'auto';
    actions.appendChild(btn);
    node.appendChild(actions);

    li.appendChild(node);

    if (hasChildren) {
      const sub = document.createElement('ol');
      sub.className = 'children';
      for (const ch of n.children) sub.appendChild(makeNode(ch));
      li.appendChild(sub);
    }
    return li;
  }

  for (const n of headings.tree) rootEl.appendChild(makeNode(n));

  // Expand/Collapse all
  const expandBtn = document.getElementById('expand-all');
  const collapseBtn = document.getElementById('collapse-all');
  if (expandBtn) expandBtn.onclick = () => {
    rootEl.querySelectorAll('li.collapsed').forEach(li => li.classList.remove('collapsed'));
  };
  if (collapseBtn) collapseBtn.onclick = () => {
    rootEl.querySelectorAll('li').forEach(li => {
      if (li.querySelector('.children')) li.classList.add('collapsed');
    });
  };
}

function renderReadability(readability) {
  document.getElementById('word-count').textContent = readability.wordCount.toLocaleString();
  document.getElementById('flesch').textContent = `${readability.flesch}`;
  const kw = readability.keyword;
  if (kw && kw.keyword) {
    document.getElementById('keyword-result').textContent = `"${kw.keyword}" — count: ${kw.count}, density: ${kw.density}% of ${kw.totalWords} words`;
  } else {
    document.getElementById('keyword-result').textContent = 'Enter a keyword and click Analyze Density';
  }
}

function renderImages(images) {
  document.getElementById('image-summary').textContent = `Images: ${images.total} — Missing alt: ${images.missingAlt.length}`;
  const list = document.getElementById('image-missing-alt');
  list.innerHTML = '';
  for (const img of images.missingAlt.slice(0, 200)) {
    const li = document.createElement('li');
    const src = img.src ? (img.src.length > 120 ? (img.src.slice(0, 117) + '...') : img.src) : '(no src)';
    li.innerHTML = `<span class="mono">${src}</span> <small>(${img.width}x${img.height})</small>`;
    list.appendChild(li);
  }
}

function getForcedTabIdFromUrl() {
  try {
    const u = new URL(window.location.href);
    const v = u.searchParams.get('tabId');
    const n = v ? Number(v) : 0;
    return Number.isFinite(n) && n > 0 ? n : undefined;
  } catch (_) {
    return undefined;
  }
}

async function refresh(keyword) {
  try {
    const forcedId = getForcedTabIdFromUrl();
    const data = await analyzeActiveTab(keyword, forcedId);
    renderMeta(data.meta);
    renderHeadings(data.headings);
    renderReadability(data.readability);
    renderImages(data.images);

    // Prepare link-based features
    const anchors = data.links.anchors || [];
    // Outbound analyzer
    const outbound = window.classifyOutbound(anchors);
    window.renderOutboundView(outbound);
    // Internal suggestions
    const suggestions = window.internalSuggestions(data.visibleText || '', anchors);
    window.renderInternalView(suggestions);

    // Wire buttons for broken links
    const checkBtn = document.getElementById('check-broken');
    const highlightBtn = document.getElementById('highlight-broken');
    let lastBroken = [];
    if (checkBtn) {
      checkBtn.onclick = async () => {
        // Precompute ignored count using the same logic as checkBrokenLinks
        const stripHash = (u) => { try { const x = new URL(u); x.hash = ''; return x.toString(); } catch { return (u || '').split('#')[0]; } };
        const baseNoHash = stripHash(data.pageUrl || '');
        // Exclude from total: empty hrefs and javascript: links
        const excludedFromTotal = anchors.filter(a => {
          const raw = (a.href || '').trim();
          if (!raw) return true;
          if (/^javascript:/i.test(raw)) return true;
          return false;
        });
        const candidates = anchors.filter(a => !excludedFromTotal.includes(a));
        const checkable = candidates.filter(a => {
          const abs = a.absolute || a.href || '';
          if (!/^https?:/i.test(abs)) return false; // ignore non-http(s) like ftp:, data:, tel:, mailto:, etc.
          const noHash = stripHash(abs);
          if (baseNoHash && noHash === baseNoHash && (abs.includes('#') || (a.href || '').startsWith('#'))) return false; // same-page fragment
          return true;
        });
        const consideredTotal = candidates.length;
        const ignored = consideredTotal - checkable.length;
        renderBrokenView(consideredTotal, 0, [], ignored);
        const { checked, broken } = await window.checkBrokenLinks(anchors, (n) => {
          document.getElementById('links-checked').textContent = n.toString();
        }, data.pageUrl);
        lastBroken = broken;
        window.renderBrokenView(consideredTotal, checked, broken, ignored);
      };
    }
    if (highlightBtn) {
      highlightBtn.onclick = async () => {
        const tabId = forcedId || (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
        if (tabId) await window.highlightBrokenOnPage(tabId, lastBroken);
      };
    }

    // Wire Factual Mistakes
    const factsBtn = document.getElementById('facts-run');
    if (factsBtn) {
      factsBtn.onclick = () => window.runFactualMistakesCheck(data.visibleText || '', data.pageUrl || '');
    }
    // Auto-run if key exists
    try {
      const k = await window.getOpenAIKey?.();
      if (k) window.runFactualMistakesCheck(data.visibleText || '', data.pageUrl || '');
    } catch {}
  } catch (e) {
    console.error(e);
    alert('Analysis failed: ' + (e.message || e));
  }
}

// UI events
const refreshBtn = document.getElementById('refresh');
const keywordBtn = document.getElementById('analyze-keyword');
const keywordInput = document.getElementById('keyword-input');
const openTabBtn = document.getElementById('open-tab');
const openWindowBtn = document.getElementById('open-window');

refreshBtn.addEventListener('click', () => refresh(keywordInput.value));
keywordBtn.addEventListener('click', () => refresh(keywordInput.value));
if (openTabBtn) {
  openTabBtn.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const tabId = tab?.id;
    const url = chrome.runtime.getURL(`panel.html${tabId ? `?tabId=${tabId}` : ''}`);
    chrome.tabs.create({ url });
  });
}
if (openWindowBtn) {
  openWindowBtn.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const tabId = tab?.id;
    const url = chrome.runtime.getURL(`panel.html${tabId ? `?tabId=${tabId}` : ''}`);
    chrome.windows.create({
      url,
      type: 'popup',
      width: 1200,
      height: 800,
      focused: true
    });
  });
}

document.addEventListener('DOMContentLoaded', () => {
  // Run analysis first so helper functions are exposed, then init settings
  refresh('');
  setTimeout(() => { window.setupSettingsUI?.(); }, 0);
  // Tab switching
  const tabs = Array.from(document.querySelectorAll('.tab'));
  const panes = Array.from(document.querySelectorAll('.tab-pane'));
  function activate(name) {
    for (const t of tabs) t.classList.toggle('active', t.getAttribute('data-tab') === name);
    for (const p of panes) p.classList.toggle('active', p.id === name);
  }
  for (const t of tabs) {
    t.addEventListener('click', () => activate(t.getAttribute('data-tab')));
  }
  // Keep Meta as default active
});
