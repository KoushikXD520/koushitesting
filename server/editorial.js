import { AppError, find, now, oneOf, optional, required, touch, uid } from './store.js';
import { readClaims } from './investigation.js';
import { learnFromApproval, preferShort, profile } from './memory.js';

const block = (kind, content, evidence = []) => ({ kind, content, evidence });
const sentence = value => /[.!?।]$/.test(value) ? value : `${value}.`;
const shortTitle = value => value.trim().split(/\s+/u).slice(0, 7).join(' ').replace(/[.,:;–-]+$/, '');

export function getArticle(store, articleId) {
  const article = find(store, 'articles', articleId);
  const versions = store.all('SELECT version, headline, instruction, language, parent, created_at FROM article_versions WHERE article_id=? ORDER BY version DESC', articleId);
  const version = versions.find(item => item.version === article.current_version);
  return { ...article, ...version, versions, blocks: versionBlocks(store, articleId, article.current_version) };
}

function versionBlocks(store, articleId, version) {
  return store.all(`SELECT position, kind, content, evidence_ids FROM article_blocks
    WHERE article_id=? AND version=? ORDER BY position`, articleId, version)
    .map(({ evidence_ids, ...item }) => ({ ...item, evidence: JSON.parse(evidence_ids) }));
}

function saveVersion(store, article, content, instruction, parent = article.current_version || null) {
  const next = store.get('SELECT COALESCE(MAX(version),0)+1 AS n FROM article_versions WHERE article_id=?', article.id).n;
  store.run('INSERT INTO article_versions VALUES (?, ?, ?, ?, ?, ?, ?)', article.id, next, content.headline, instruction,
    content.language || 'en', parent, now());
  for (const [index, item] of content.blocks.entries()) {
    store.run('INSERT INTO article_blocks VALUES (?, ?, ?, ?, ?, ?)', article.id, next, index, item.kind, item.content, JSON.stringify(item.evidence));
  }
  store.run("UPDATE articles SET status='draft', approved_at=NULL, current_version=? WHERE id=?", next, article.id);
  touch(store, article.investigation_id);
  return getArticle(store, article.id);
}

function attribution(claim) {
  if (claim.origin === 'document') return `${claim.source} states: “${claim.quotation}”`;
  if (claim.origin === 'observation') return `Reporter observation (${claim.source}): “${claim.quotation}”`;
  if (!claim.correction) return `${claim.source} said: “${claim.quotation}”`;
  return `${claim.source}’s account, transcribed and corrected by the reporter: ${sentence(claim.content)}`;
}

function draftContent(store, investigation, claims, order) {
  const title = investigation.title;
  const records = claims.filter(claim => claim.verification === 'verified');
  const groups = order ? [...order.map(id => claims.find(c => c.id === id)), ...claims.filter(c => !order.includes(c.id))] : claims;
  const firstIds = groups.slice(0, 2).map(c => c.id);
  const blocks = [block('opening', records.length ?
    `Reporting on ${title} draws on the attributed accounts and evidence below.` :
    `Accounts collected for ${title} are presented below. Independent verification remains pending.`, firstIds)];
  for (const claim of groups) blocks.push(block('account', attribution(claim), [claim.id]));
  const conflicts = store.all("SELECT left_id, right_id, status FROM discrepancies WHERE investigation_id=? AND active=1 AND status!='resolved'", investigation.id);
  if (conflicts.length) {
    blocks.push(block('verification', 'Some accounts describe the issue differently. The differences remain under review.',
      [...new Set(conflicts.flatMap(({ left_id, right_id }) => [left_id, right_id]))]));
  }
  return { headline: preferShort(store) ? shortTitle(title) : `${title} — What the sources say`, blocks, language: 'en' };
}

export async function generateArticle(store, providers, investigationId, signal) {
  const investigation = find(store, 'investigations', investigationId);
  const claims = readClaims(store, investigationId);
  if (!claims.length) throw new AppError('Add source material before generating an article.');
  let order;
  let warning;
  let usedModel = false;
  if (providers.features.reasoning && profile(store).cloud_reasoning) {
    const publicClaims = claims.filter(c => !c.confidential).slice(0, 35);
    try {
      if (publicClaims.length) {
        const model = await providers.json('Suggest an editorial ordering of evidence IDs for a balanced news draft. Return {"order":["id"]}. Include opposing accounts. Output IDs only.', {
          topic: investigation.title, evidence: publicClaims.map(c => ({ id: c.id, text: c.content.slice(0, 850) }))
        }, signal);
        if (!Array.isArray(model?.order) || !model.order.length || model.order.length > publicClaims.length ||
          new Set(model.order).size !== model.order.length ||
          !model.order.every(id => publicClaims.some(c => c.id === id))) throw new Error('Invalid order');
        order = model.order;
        usedModel = true;
      }
    } catch {
      warning = 'Editorial reasoning was unavailable. A source-linked draft was generated locally.';
    }
  }
  if (signal?.aborted) throw new AppError('The request was cancelled.', 409);
  const current = readClaims(store, investigationId);
  if (claims.length !== current.length || claims.some((claim, index) => claim.id !== current[index].id ||
      claim.source !== current[index].source || claim.verification !== current[index].verification)) {
    throw new AppError('The evidence changed while drafting. Generate the draft again.', 409);
  }
  const article = store.tx(() => {
    let existing = store.get('SELECT * FROM articles WHERE investigation_id=?', investigationId);
    if (!existing) {
      store.run('INSERT INTO articles(id, investigation_id) VALUES (?, ?)', uid(), investigationId);
      existing = store.get('SELECT * FROM articles WHERE investigation_id=?', investigationId);
    }
    return saveVersion(store, existing, draftContent(store, investigation, current, order), usedModel ? 'Generate with suggested evidence order' : 'Generate from evidence');
  });
  return { article, warning };
}

export function verification(store, articleId) {
  const article = getArticle(store, articleId);
  const claims = readClaims(store, article.investigation_id, true);
  const included = new Set(article.blocks.flatMap(item => item.evidence));
  const unsupported = article.blocks.filter(item => !item.evidence.length ||
    item.evidence.some(id => !claims.some(c => c.id === id && c.active))).map(item => item.position + 1);
  const discrepancies = store.all("SELECT * FROM discrepancies WHERE investigation_id=? AND active=1 AND status!='resolved'", article.investigation_id);
  return {
    unsupported, unverified: claims.filter(claim => included.has(claim.id) && claim.active && claim.verification !== 'verified'),
    omitted: claims.filter(claim => !included.has(claim.id) && claim.active),
    discrepancies,
    questions: store.all("SELECT * FROM questions WHERE investigation_id=? AND active=1 AND answer='' ORDER BY priority", article.investigation_id),
    confidential: claims.filter(claim => included.has(claim.id) && claim.active && claim.confidential).length
  };
}

function findSource(claims, value) {
  const search = required(value, 'Source name or role', 180).toLowerCase();
  const matches = claims.filter(c => [c.name, c.role, c.label, c.source].some(text => text?.toLowerCase().includes(search)));
  const sources = new Set(matches.map(c => c.speaker_id || c.document_id));
  if (sources.size !== 1) throw new AppError(sources.size ? 'Several sources match. Give a more specific name or label.' : `No sourced statement from “${value}” was found.`);
  return matches;
}

export async function editArticle(store, providers, articleId, input, signal) {
  const article = getArticle(store, articleId);
  const type = oneOf(input.type, ['shorten_headline', 'include_source', 'shorten_and_include', 'move_source', 'rewrite_opening',
    'shorten_article', 'exclude', 'replace_block', 'headline', 'translate'], 'edit');
  const context = article.blocks.map(item => ({ ...item, evidence: [...item.evidence] }));
  const content = { headline: article.headline, blocks: context, language: article.language };
  const claims = readClaims(store, article.investigation_id);
  const position = input.position === undefined ? 0 : Number(input.position) - 1;
  if (['replace_block', 'exclude', 'translate', 'shorten_article'].includes(type) && input.confirm !== true) {
    throw new AppError('Confirm this substantive edit before applying it.');
  }
  if (['shorten_headline', 'shorten_and_include'].includes(type)) {
    const investigation = find(store, 'investigations', article.investigation_id);
    content.headline = shortTitle(article.headline.replace(/ — What the sources say$/, '') || investigation.title);
  }
  if (['include_source', 'shorten_and_include', 'move_source'].includes(type)) {
    const sources = findSource(claims, input.source);
    const first = sources[0];
    let point = context.findIndex(item => item.kind === 'account' && item.evidence.includes(first.id));
    const item = point >= 0 ? context.splice(point, 1)[0] : block('account', attribution(first), [first.id]);
    context.splice(type === 'move_source' ? Math.max(0, Math.min(position, context.length)) : 1, 0, item);
  }
  if (type === 'rewrite_opening') {
    const lead = claims.find(claim => context.find(item => item.kind === 'account')?.evidence.includes(claim.id));
    if (!lead) throw new AppError('The article has no active evidence to use for the opening.');
    const opening = context.findIndex(item => item.kind === 'opening');
    context.splice(opening < 0 ? 0 : opening, opening < 0 ? 0 : 1, block('opening', attribution(lead), [lead.id]));
  }
  if (type === 'shorten_article') {
    const seen = new Set();
    content.blocks = context.filter(item => {
      const signature = JSON.stringify([item.kind, item.content, item.evidence]);
      if (seen.has(signature)) return false;
      seen.add(signature);
      return true;
    });
    content.headline = shortTitle(content.headline.replace(/ — What the sources say$/, ''));
  }
  if (['replace_block', 'exclude'].includes(type)) {
    if (!Number.isInteger(position) || !context[position]) throw new AppError('Choose an existing paragraph by number.');
    if (type === 'exclude') context.splice(position, 1);
    if (type === 'replace_block') {
      const text = required(input.text, 'Replacement text', 5000);
      const evidence = Array.isArray(input.evidence) ? [...new Set(input.evidence)] : [];
      if (!evidence.length || !evidence.every(id => claims.some(c => c.id === id))) {
        throw new AppError('The replacement needs existing evidence. Add or select the source first.');
      }
      context[position] = block('manual', text, evidence);
    }
    if (!context.length) throw new AppError('Keep at least one sourced paragraph.');
  }
  if (type === 'headline') content.headline = required(input.text, 'Headline', 180);
  if (type === 'translate') {
    if (!providers.features.reasoning || !profile(store).cloud_reasoning) throw new AppError('Translation requires enabled external reasoning.');
    const language = oneOf(input.language, ['hi', 'te', 'en'], 'translation language');
    const ids = new Set(article.blocks.flatMap(item => item.evidence));
    if (claims.some(c => ids.has(c.id) && c.confidential)) throw new AppError('This article contains confidential source material.');
    if (context.length > 35) throw new AppError('Translate articles with up to 35 paragraphs at a time.');
    const result = await providers.json(`Translate this article into language code ${language}. Preserve all attributions and uncertainty. Return {"headline":"...","blocks":["..."]} in identical block order.`,
      { headline: article.headline, evidence: context.map(item => item.content) }, signal);
    if (typeof result?.headline !== 'string' || !result.headline.trim() || result.headline.length > 240 ||
      !Array.isArray(result.blocks) || result.blocks.length !== context.length ||
      result.blocks.some(text => typeof text !== 'string' || !text.trim() || text.length > 14000)) {
      throw new AppError('Translation returned an invalid result. The draft is unchanged.', 502);
    }
    content.headline = result.headline;
    content.language = language;
    content.blocks = context.map((item, index) => ({ ...item, content: result.blocks[index] }));
  }
  if (signal?.aborted || find(store, 'articles', articleId).current_version !== article.current_version) {
    throw new AppError('The draft changed or editing was cancelled. Try again.', 409);
  }
  const instruction = optional(input.instruction, 'Revision note', 400) || type.replaceAll('_', ' ');
  return store.tx(() => saveVersion(store, article, content, instruction));
}

export function restoreArticle(store, articleId, version, undo = false) {
  const article = getArticle(store, articleId);
  const previous = undo ? article.parent : version;
  const target = article.versions.find(item => item.version === previous);
  if (!target) throw new AppError('There is no matching revision to restore.');
  const content = { headline: target.headline, language: target.language, blocks: versionBlocks(store, articleId, previous) };
  return store.tx(() => saveVersion(store, article, content, undo ? `Undo revision ${article.current_version}` : `Restore revision ${previous}`,
    undo ? target.parent : article.current_version));
}

export function approveArticle(store, articleId, input) {
  if (input.confirm !== true) throw new AppError('Explicit human approval is required.');
  const article = getArticle(store, articleId);
  if (input.version !== article.current_version) throw new AppError('Review the current revision before approving it.', 409);
  const review = verification(store, articleId);
  if (review.unsupported.length) throw new AppError('Fix paragraphs with missing or superseded evidence before approving.');
  if ((review.unverified.length || review.omitted.length || review.discrepancies.length || review.confidential || review.questions.length) &&
      input.acknowledge !== true) {
    throw new AppError('Acknowledge the remaining editorial review items.');

  }
  return store.tx(() => {
    store.run("UPDATE articles SET status='approved', approved_at=? WHERE id=?", now(), articleId);
    learnFromApproval(store, article, article.headline);
    touch(store, article.investigation_id);
    return getArticle(store, articleId);
  });
}

export function exportArticle(store, articleId, format) {
  const article = getArticle(store, articleId);
  if (article.status !== 'approved' || verification(store, articleId).unsupported.length) {
    throw new AppError('Review and approve the current evidence-linked draft before exporting.', 409);
  }
  return [`${format === 'md' ? '# ' : ''}${article.headline}`, ...article.blocks.map(item => item.content)].join('\n\n') + '\n';
}
