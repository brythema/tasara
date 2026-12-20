import {
  ASK_TASARA_KNOWLEDGE,
  ASK_TASARA_PAGE_LABELS,
  ASK_TASARA_PAGE_PROMPTS
} from './ask-tasara-knowledge.js';

const SUPPORT_NUMBER = '2347040196666';
const STOP_WORDS = new Set(['a','an','and','are','as','at','be','can','do','does','for','from','how','i','in','is','it','me','my','of','on','or','the','this','to','what','when','where','who','why','with','you','your','please','tell','about']);
const SYNONYMS = {
  seller: ['merchant', 'steward', 'vendor', 'business'],
  merchant: ['seller', 'steward', 'vendor'],
  buyer: ['participant', 'member', 'customer'],
  participant: ['buyer', 'member'],
  coin: ['omni', 'asset'],
  cryptocurrency: ['crypto', 'coin', 'currency'],
  fractional: ['fraction', 'decimal', 'unit', 'subunit'],
  unit: ['fraction', 'subunit', '0.001'],
  transfer: ['send', 'receive', 'transaction'],
  send: ['transfer', 'outgoing'],
  receive: ['incoming', 'credit'],
  balance: ['wallet', 'available'],
  wallet: ['balance', 'omni', 'transaction'],
  verification: ['approval', 'review', 'kyc', 'identity'],
  support: ['help', 'whatsapp', 'contact', 'representative']
};

const pageLabel = page => ASK_TASARA_PAGE_LABELS[page] || 'the TASARA website';

function normalize(value) {
  return String(value || '')
    .toLocaleLowerCase('en')
    .replace(/&amp;/g, ' and ')
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9.\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function terms(value) {
  return normalize(value).split(' ').filter(token => token && (!STOP_WORDS.has(token) || token === 'omni'));
}

function expandedTerms(queryTerms) {
  const expanded = new Set(queryTerms);
  for (const term of queryTerms) {
    for (const synonym of SYNONYMS[term] || []) expanded.add(synonym);
  }
  return expanded;
}

export function retrieveAnswer(question, page = "home", section = "") {
  const normalizedQuestion = normalize(question);
  // The assistant is not connected to authenticated member records. Never
  // answer requests for a person's actual balance or private account state.
  const asksForPrivateBalance = /\b(private|personal|current|available)\b/.test(normalizedQuestion) && /\bbalance\b/.test(normalizedQuestion);
  const asksForOwnBalanceValue = /\b(my|mine|friend|someone|another member)\b/.test(normalizedQuestion) && /\b(balance|wallet amount|how much omni)\b/.test(normalizedQuestion) && /\b(what is|show|tell me|how much|check)\b/.test(normalizedQuestion);
  if (asksForPrivateBalance || asksForOwnBalanceValue) return null;
  const queryTerms = terms(normalizedQuestion);
  const expanded = expandedTerms(queryTerms);
  if (!normalizedQuestion || !queryTerms.length) return null;

  const ranked = ASK_TASARA_KNOWLEDGE.map(entry => {
    const aliasHit = entry.aliases.some(alias => {
      const normalizedAlias = normalize(alias);
      return normalizedQuestion === normalizedAlias ||
        (normalizedAlias.length > 9 && normalizedQuestion.includes(normalizedAlias)) ||
        (normalizedQuestion.length > 12 && normalizedAlias.includes(normalizedQuestion));
    });

    const keywordSet = new Set([
      ...terms(entry.title),
      ...entry.keywords.flatMap(keyword => terms(keyword)),
      ...entry.aliases.flatMap(alias => terms(alias))
    ]);
    let overlap = 0;
    for (const term of expanded) {
      if (keywordSet.has(term)) overlap += queryTerms.includes(term) ? 2.1 : 0.9;
    }

    const answerTerms = new Set(terms(entry.answer));
    let answerOverlap = 0;
    for (const term of queryTerms) if (answerTerms.has(term)) answerOverlap += 0.22;
    const pageBonus = entry.pages.includes(page) ? 1.0 : 0;
    const sectionTerms = terms(section);
    const sectionBonus = sectionTerms.reduce((score, term) => score + (keywordSet.has(term) ? 0.45 : 0), 0);
    const phraseBonus = aliasHit ? 7.5 : 0;
    return { entry, score: phraseBonus + overlap + answerOverlap + pageBonus + Math.min(sectionBonus, 1.2) };
  }).sort((a, b) => b.score - a.score);

  const best = ranked[0];
  const second = ranked[1];
  if (!best || best.score < 3.0) return null;
  if (best.score < 5.0 && second && best.score - second.score < 0.7) return null;
  return { ...best.entry, confidenceScore: best.score };
}

function currentSectionLabel() {
  const hash = window.location.hash;
  if (hash) {
    const section = document.querySelector(hash);
    if (section) {
      const heading = section.querySelector('h1,h2,h3');
      if (heading?.textContent.trim()) return heading.textContent.trim();
    }
  }
  return '';
}

export function buildWhatsAppLink(question, page, section) {
  const rawQuestion = String(question || '').trim().slice(0, 700);
  const containsSensitiveCredentials = /\b(password|passcode|one[ -]?time|otp|pin|verification code|national id|nin|bvn|passport|driver.?s license|home address|street address|account number|account code|transaction reference)\b|\b\d{6,}\b|(?:\+?\d[\d\s().-]{7,}\d)|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:₦|\bNGN\b|\bUSD\b|\$)\s?\d[\d,]*(?:\.\d{1,2})?/i.test(rawQuestion);
  const containsPersonalWalletDetail =
    ( /\b\d[\d,.]*\s*(?:omni|units?)\b/i.test(rawQuestion)
      && /\b(?:my|mine|our|i|we|wallet|balance|account|transaction|transfer|received|sent|transferred|credited|debited)\b/i.test(rawQuestion) )
    || ( /\b(?:wallet|balance|account|transaction|transfer)\b/i.test(rawQuestion)
      && /\b(?:failed|missing|disappeared|wrong|pending|not received|not showing|deducted|debited)\b/i.test(rawQuestion)
      && /\b(?:my|mine|our|i|we)\b/i.test(rawQuestion) );
  const safeQuestion = containsSensitiveCredentials || containsPersonalWalletDetail
    ? 'I have a question that may include sensitive account or wallet information. I will share the details directly with support.'
    : rawQuestion;
  const context = section ? `${pageLabel(page)} — ${section}` : pageLabel(page);
  const message = [
    'Hello TASARA Support, I need help with a question for the TASARA team.',
    `Question: ${safeQuestion}`,
    `Website context: ${context}`
  ].join('\n');
  return `https://wa.me/${SUPPORT_NUMBER}?text=${encodeURIComponent(message)}`;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function initAskTasara() {
  if (document.getElementById('askTasaraRoot')) return;

  const page = document.body.dataset.page || 'home';
  let isOpen = false;
  let visibleSection = '';
  const initialSection = currentSectionLabel();
  if (initialSection) visibleSection = initialSection;

  const root = el('div', `ask-tasara-root${page === 'dashboard-admin' ? ' ask-tasara-admin' : ''}`);
  root.id = 'askTasaraRoot';

  const launcher = el('button', 'ask-tasara-launcher');
  launcher.type = 'button';
  launcher.setAttribute('aria-haspopup', 'dialog');
  launcher.setAttribute('aria-expanded', 'false');
  launcher.setAttribute('aria-controls', 'askTasaraPanel');
  launcher.innerHTML = '<span class="ask-tasara-launcher-icon" aria-hidden="true">✦</span><span>Ask TASARA</span>';

  const panel = el('section', 'ask-tasara-panel');
  panel.id = 'askTasaraPanel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'false');
  panel.setAttribute('aria-labelledby', 'askTasaraTitle');
  panel.hidden = true;

  const header = el('header', 'ask-tasara-header');
  const identity = el('div', 'ask-tasara-identity');
  const avatar = el('div', 'ask-tasara-avatar', 'T');
  avatar.setAttribute('aria-hidden', 'true');
  const identityText = el('div', 'ask-tasara-identity-text');
  const heading = el('h2', '', 'Ask TASARA');
  heading.id = 'askTasaraTitle';
  const status = el('p', '', 'TASARA information assistant');
  identityText.append(heading, status);
  identity.append(avatar, identityText);
  const headerActions = el('div', 'ask-tasara-header-actions');
  const clearButton = el('button', 'ask-tasara-icon-button', '↺');
  clearButton.type = 'button';
  clearButton.setAttribute('aria-label', 'Clear conversation');
  const closeButton = el('button', 'ask-tasara-icon-button', '×');
  closeButton.type = 'button';
  closeButton.setAttribute('aria-label', 'Close Ask TASARA');
  headerActions.append(clearButton, closeButton);
  header.append(identity, headerActions);

  const contextBar = el('div', 'ask-tasara-context');
  const contextDot = el('span', 'ask-tasara-context-dot');
  const contextText = el('span', '', `Context: ${pageLabel(page)}`);
  contextBar.append(contextDot, contextText);

  const messages = el('div', 'ask-tasara-messages');
  messages.id = 'askTasaraMessages';
  messages.setAttribute('aria-live', 'polite');
  messages.setAttribute('aria-relevant', 'additions text');

  const form = el('form', 'ask-tasara-form');
  const inputWrap = el('div', 'ask-tasara-input-wrap');
  const input = el('input', 'ask-tasara-input');
  input.type = 'text';
  input.name = 'question';
  input.maxLength = 500;
  input.autocomplete = 'off';
  input.placeholder = 'Ask a question about TASARA…';
  input.setAttribute('aria-label', 'Ask a question about TASARA');
  const send = el('button', 'ask-tasara-send', 'Send');
  send.type = 'submit';
  inputWrap.append(input, send);
  const note = el('p', 'ask-tasara-note', 'Answers are retrieved from TASARA’s approved information library. I do not have live access to your account. Do not enter passwords, OTPs or private account details.');
  form.append(inputWrap, note);

  panel.append(header, contextBar, messages, form);
  root.append(launcher, panel);
  document.body.append(root);

  function scrollMessages() { messages.scrollTop = messages.scrollHeight; }

  function appendMessage(kind, text, source) {
    const wrapper = el('article', `ask-tasara-message ask-tasara-message-${kind}`);
    const label = el('div', 'ask-tasara-message-label', kind === 'user' ? 'You' : 'Ask TASARA');
    const bubble = el('div', 'ask-tasara-bubble', text);
    wrapper.append(label, bubble);
    if (source) {
      const sourceLine = el('a', 'ask-tasara-source', `Source: ${source.label}`);
      sourceLine.href = source.href;
      sourceLine.target = '_blank';
      sourceLine.rel = 'noopener noreferrer';
      wrapper.append(sourceLine);
    }
    messages.append(wrapper);
    scrollMessages();
    return wrapper;
  }

  function appendWhatsAppAction(question) {
    const section = visibleSection || currentSectionLabel();
    const link = el('a', 'ask-tasara-whatsapp', 'Speak to a TASARA representative on WhatsApp');
    link.href = buildWhatsAppLink(question, page, section);
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.setAttribute('aria-label', 'Open WhatsApp with TASARA support. Your question and current page will be included.');
    const row = el('div', 'ask-tasara-action-row');
    row.append(link);
    messages.append(row);
    scrollMessages();
  }

  function addPromptButtons() {
    const prompts = ASK_TASARA_PAGE_PROMPTS[page] || ASK_TASARA_PAGE_PROMPTS.home;
    const group = el('div', 'ask-tasara-prompts');
    const caption = el('p', 'ask-tasara-prompts-caption', 'You could ask:');
    group.append(caption);
    prompts.forEach(prompt => {
      const button = el('button', 'ask-tasara-prompt', prompt);
      button.type = 'button';
      button.addEventListener('click', () => handleQuestion(prompt));
      group.append(button);
    });
    messages.append(group);
    scrollMessages();
  }

  function addWelcome() {
    const context = visibleSection || currentSectionLabel();
    const welcome = context
      ? `Hello! I can help explain TASARA. I see you are viewing “${context}” on ${pageLabel(page)}. Ask me about TASARA, Omni, membership, Merchant Stewardship or the wallet.`
      : `Hello! I’m Ask TASARA. I can help explain the platform, Omni, membership, Merchant Stewardship, the wallet and support channels. What would you like to know?`;
    appendMessage('assistant', welcome);
    addPromptButtons();
  }

  function handleQuestion(question) {
    const cleanQuestion = String(question || '').trim();
    if (!cleanQuestion) return;
    appendMessage('user', cleanQuestion);
    input.value = '';

    const normalized = normalize(cleanQuestion);
    if (/^(hi|hello|hey|good morning|good afternoon|good evening|how are you)$/.test(normalized)) {
      appendMessage('assistant', 'Hello! I’m here to help you understand TASARA. You can ask me about the platform, Omni, membership, Merchant Stewardship, the wallet or how to reach the team.');
      addPromptButtons();
      return;
    }
    const result = retrieveAnswer(cleanQuestion, page, visibleSection);
    if (result) {
      appendMessage('assistant', result.answer, { label: result.source, href: result.href });
    } else {
      appendMessage('assistant', 'I do not have a verified answer to that question in my current TASARA knowledge library. I do not want to guess or give you incorrect information. You can ask a TASARA representative directly on WhatsApp; I will include your question and the page you are viewing, but not your private account data.');
      appendWhatsAppAction(cleanQuestion);
    }
    scrollMessages();
  }

  let previousBodyOverflow = '';
  const isMobileDialog = () => window.matchMedia('(max-width: 520px)').matches;

  function openPanel() {
    isOpen = true;
    panel.hidden = false;
    root.classList.add('is-open');
    launcher.setAttribute('aria-expanded', 'true');
    launcher.classList.add('is-open');
    panel.setAttribute('aria-modal', String(isMobileDialog()));
    if (isMobileDialog()) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    if (!messages.childElementCount) addWelcome();
    window.requestAnimationFrame(() => input.focus({ preventScroll: true }));
  }

  function closePanel() {
    if (!isOpen) return;
    isOpen = false;
    panel.hidden = true;
    panel.setAttribute('aria-modal', 'false');
    root.classList.remove('is-open');
    launcher.setAttribute('aria-expanded', 'false');
    launcher.classList.remove('is-open');
    document.body.style.overflow = previousBodyOverflow;
    launcher.focus({ preventScroll: true });
  }

  launcher.addEventListener('click', () => isOpen ? closePanel() : openPanel());
  closeButton.addEventListener('click', closePanel);
  root.addEventListener('click', event => {
    if (isOpen && event.target === root) closePanel();
  });
  clearButton.addEventListener('click', () => {
    messages.replaceChildren();
    addWelcome();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    handleQuestion(input.value);
  });
  document.addEventListener('keydown', event => {
    if (!isOpen) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closePanel();
      return;
    }
    if (event.key !== 'Tab' || !isMobileDialog()) return;
    const focusable = [...panel.querySelectorAll('button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')]
      .filter(element => !element.hidden && element.getClientRects().length);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  const updateViewport = () => {
    if (!window.visualViewport) return;
    root.style.setProperty('--ask-visual-viewport-height', `${Math.round(window.visualViewport.height)}px`);
    root.style.setProperty('--ask-visual-viewport-offset-top', `${Math.round(window.visualViewport.offsetTop)}px`);
    if (isOpen) panel.setAttribute('aria-modal', String(isMobileDialog()));
  };
  updateViewport();
  window.visualViewport?.addEventListener('resize', updateViewport, { passive: true });
  window.visualViewport?.addEventListener('scroll', updateViewport, { passive: true });
  window.addEventListener('pagehide', () => {
    window.visualViewport?.removeEventListener('resize', updateViewport);
    window.visualViewport?.removeEventListener('scroll', updateViewport);
  }, { once: true });

  // Update the visible context when a visitor scrolls into a named section.
  const sections = [...document.querySelectorAll('main section')];
  if ('IntersectionObserver' in window && sections.length) {
    const observer = new IntersectionObserver(entries => {
      const visible = entries.filter(entry => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (!visible) return;
      const headingText = visible.target.querySelector('h1,h2,h3')?.textContent.trim();
      if (headingText) {
        visibleSection = headingText;
        contextText.textContent = `Context: ${pageLabel(page)} · ${headingText}`;
      }
    }, { threshold: [0.25, 0.55] });
    sections.forEach(section => observer.observe(section));
  }

  // On authenticated dashboards, keep the assistant strictly informational.
  if (page.startsWith('dashboard-')) {
    note.textContent = 'Information only: I cannot view your private balance, identity documents or account records. Never enter passwords or OTPs.';
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAskTasara, { once: true });
  } else {
    initAskTasara();
  }
}
