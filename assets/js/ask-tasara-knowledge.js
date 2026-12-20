/*
 * Ask TASARA — curated, source-backed knowledge library.
 * This is intentionally a local retrieval assistant, not a generative AI model.
 * Every response below is authored from TASARA's website, FAQ, Terms or current
 * application behaviour. Unknown questions are escalated rather than guessed.
 */
export const ASK_TASARA_KNOWLEDGE = [
  {
    id: 'tasara-overview',
    title: 'What TASARA is',
    aliases: ['what is tasara', 'tell me about tasara', 'what does tasara do', 'explain tasara', 'why was tasara created', 'what is the tasara network'],
    keywords: ['tasara', 'platform', 'network', 'economic', 'initiative', 'africa', 'trade', 'work', 'record', 'identity', 'standing', 'purpose'],
    pages: ['home', 'about', 'how-it-works'],
    answer: 'TASARA is an economic network initiative of Iron Mint Stewardship Limited. The current release provides member registration, System Participant and Merchant Steward dashboards, an Administrator-reviewed Merchant Steward application process and an internal Omni wallet for eligible members. The wallet records supported Omni allocations and transfers. The current release does not yet record independent goods-and-services deals or deliveries arranged outside the platform.',
    source: 'About TASARA and How It Works',
    href: 'about.html'
  },
  {
    id: 'how-it-works',
    title: 'How TASARA works',
    aliases: ['how does tasara work', 'how does the system work', 'what does tasara currently do', 'what features are available now', 'how do i join the network'],
    keywords: ['process', 'registration', 'member', 'seller', 'buyer', 'application', 'approval', 'wallet', 'omni', 'transfer', 'current', 'release', 'feature'],
    pages: ['how-it-works', 'home'],
    answer: 'In the current release, a person registers as a System Participant or applies to become a Merchant Steward. Merchant Steward applications are reviewed by an Administrator and applicants receive email updates. Eligible members can use the internal Omni wallet for supported allocations and transfers. The wallet records those Omni movements only; it does not record or verify independent goods, service orders or deliveries arranged outside TASARA.',
    source: 'How It Works and Terms of Service, sections 2 and 6',
    href: 'assets/docs/terms-of-service.pdf'
  },
  {
    id: 'not-marketplace',
    title: 'Whether TASARA is a marketplace',
    aliases: ['is tasara a marketplace', 'can i buy on tasara', 'can i sell on the website', 'does tasara process payments', 'does tasara take payment', 'can i pay on the website'],
    keywords: ['marketplace', 'buy', 'sell', 'payment', 'checkout', 'website', 'request', 'merchant', 'off-platform', 'transaction'],
    pages: ['home', 'about', 'how-it-works', 'contact'],
    answer: 'No. The current TASARA website is not a public marketplace and does not provide a Merchant Steward/product directory, public product listings, a Book / Request form or order routing. It provides member accounts, the Merchant Steward application/review process and an internal Omni wallet for eligible members. The wallet records supported Omni allocations and transfers; it does not verify independent goods or services.',
    source: 'FAQ and Terms of Service, sections 2 and 6',
    href: 'assets/docs/terms-of-service.pdf'
  },
  {
    id: 'omni-definition',
    title: 'What Omni is',
    aliases: ['what is omni', 'is omni a coin', 'what coin does tasara use', 'is omni a voucher', 'is omni a receipt', 'what is the tasara coin'],
    keywords: ['omni', 'coin', 'asset', 'currency', 'token', 'voucher', 'receipt', 'network', 'tasara'],
    pages: ['about', 'home', 'dashboard-buyer', 'dashboard-seller'],
    answer: 'Omni is the coin used within the TASARA network. Omni is not a financial instrument. It is a TASARA network-only coin and may be used and transferred only within TASARA through supported wallet functions. It cannot be transferred to an external wallet or used outside TASARA.',
    source: 'FAQ and Terms of Service, section 5',
    href: 'assets/docs/terms-of-service.pdf'
  },
  {
    id: 'omni-vs-national-currency',
    title: 'Omni and national currencies',
    aliases: ['is omni cryptocurrency', 'is omni crypto', 'can omni replace naira', 'is omni legal tender', 'can i pay for goods with omni', 'is omni publicly traded', 'is omni a financial instrument'],
    keywords: ['crypto', 'cryptocurrency', 'naira', 'national', 'currency', 'legal', 'tender', 'publicly', 'traded', 'investment', 'security', 'financial', 'instrument', 'cash', 'deposit'],
    pages: ['about'],
    answer: 'Omni is not a financial instrument. It is not national currency or legal tender, a bank deposit, security, investment, publicly traded asset or claim for cash or other assets. It can only be used and transferred within the TASARA network through supported platform functions. It is not a replacement for the Naira or another national currency.',
    source: 'FAQ and Terms of Service, section 5',
    href: 'assets/docs/terms-of-service.pdf'
  },
  {
    id: 'omni-network-only',
    title: 'Whether Omni can leave the TASARA network',
    aliases: ['can i use omni outside tasara', 'can i transfer omni to another wallet', 'can i withdraw omni', 'can i send omni to an external wallet', 'can omni be exchanged for cash', 'can i sell omni', 'where can i use omni', 'can another app accept omni'],
    keywords: ['omni', 'outside', 'external', 'wallet', 'withdraw', 'cash', 'exchange', 'transfer', 'network', 'only', 'financial', 'instrument'],
    pages: ['about', 'dashboard-buyer', 'dashboard-seller', 'signup'],
    answer: 'No. Omni is a TASARA network-only coin. It may be used and transferred only within TASARA through the wallet functions the platform supports. It cannot be transferred to an external wallet, exchanged on a public market, redeemed for cash or used outside the TASARA network. Omni is not a financial instrument.',
    source: 'Terms of Service, section 5 and FAQ',
    href: 'assets/docs/terms-of-service.pdf'
  },
  {
    id: 'omni-units',
    title: 'Omni and its smaller units',
    aliases: ['what is a unit', 'what are omni units', 'how many units in one omni', 'how is omni divided', 'what is 0.001 omni', 'is a unit a separate coin', 'difference between omni and units'],
    keywords: ['omni', 'unit', 'units', 'fraction', 'fractional', 'denomination', 'decimal', '0.001', '1000', 'subunit'],
    pages: ['about', 'dashboard-buyer', 'dashboard-seller'],
    answer: 'Omni is the coin. Units are smaller denominations of that same coin; they are not a separate coin. One Omni is divided into 1,000 units, so one unit equals 0.001 Omni. In other words, 0.001 Omni is a fractional amount of Omni.',
    source: 'FAQ and Terms of Service, section 5',
    href: 'assets/docs/faq.pdf'
  },
  {
    id: 'omni-current-precision',
    title: 'Whether the wallet currently accepts 0.001 Omni',
    aliases: ['can i send 0.001 omni now', 'can i transfer one unit', 'can i send fractional omni', 'does wallet support decimals', 'why cant i enter decimal omni', 'minimum omni transfer'],
    keywords: ['omni', 'send', 'transfer', 'fractional', 'decimal', '0.001', 'minimum', 'current', 'wallet', 'precision'],
    pages: ['dashboard-buyer', 'dashboard-seller', 'login'],
    answer: 'Omni is divisible into 1,000 subunits. The wallet accepts amounts from 0.001 Omni upward, in increments of 0.001 Omni, and rejects amounts with more than three decimal places. The fixed maximum supply is 10,000 Omni.',
    source: 'FAQ and current wallet implementation',
    href: 'assets/docs/faq.pdf'
  },
  {
    id: 'system-participant',
    title: 'System Participant membership',
    aliases: ['what is a system participant', 'how do i join as a buyer', 'how do i create a buyer account', 'is buyer registration free', 'do i pay to join tasara', 'is there an age limit', 'what is the minimum age', 'how old must i be'],
    keywords: ['system', 'participant', 'buyer', 'member', 'register', 'registration', 'free', 'join', 'account'],
    pages: ['signup', 'home', 'about'],
    answer: 'A System Participant is a general member of TASARA, commonly described as a buyer or participant. The published FAQ says signing up as a System Participant is free. The Terms state that users must be at least 18 years old to register. Use the Create your account page and select the buyer/System Participant option.',
    source: 'FAQ, Terms of Service section 3, and Sign Up page',
    href: 'signup.html'
  },
  {
    id: 'merchant-steward-definition',
    title: 'What a Merchant Steward is',
    aliases: ['what is a merchant steward', 'what is a steward', 'who can sell on tasara', 'what is stewardship'],
    keywords: ['merchant', 'steward', 'seller', 'business', 'vendor', 'verified', 'verification', 'trade'],
    pages: ['stewardship', 'signup', 'about'],
    answer: 'A Merchant Steward is a seller or business that has completed TASARA’s verification and authorisation process. Merchant Stewards are organised into four tiers that reflect the scale and scope of their trade activity. An application is reviewed by a TASARA Administrator. Approval activates the Merchant Steward status on the member account; the current release does not provide a public directory listing or booking workflow.',
    source: 'Merchant Stewardship page and Terms of Service section 4',
    href: 'stewardship.html'
  },
  {
    id: 'merchant-application',
    title: 'How to apply as a Merchant Steward',
    aliases: ['how do i become a merchant steward', 'how do i apply as a merchant steward', 'seller registration steps', 'how do i register my business', 'what documents do i need to upload', 'how long does verification take'],
    keywords: ['apply', 'application', 'merchant', 'steward', 'seller', 'business', 'tier', 'document', 'upload', 'government', 'id', 'verify', 'approval', 'email', 'pending'],
    pages: ['signup', 'stewardship', 'contact'],
    answer: 'The current sign-up flow asks an applicant to select the Seller role, enter their details, choose a Stewardship tier and upload one government-issued ID (National ID, passport or driver’s licence). An Administrator reviews the application before approval. TASARA sends an email when the application is received and another when an Administrator approves or rejects it. Review timing can vary; the dashboard status is authoritative. Full Merchant Steward terms are provided directly to applicants.',
    source: 'Sign Up, Merchant Stewardship and Contact pages',
    href: 'signup.html?role=seller'
  },
  {
    id: 'stewardship-tiers',
    title: 'Merchant Steward tiers',
    aliases: ['what are the tasara tiers', 'what are the stewardship levels', 'which tier should i choose', 'what is tier 1', 'what is tier 2', 'what is tier 3', 'what is tier 4'],
    keywords: ['tier', 'tiers', 'micro', 'essential', 'strategic', 'foundational', 'steward', 'stake', 'scale', 'business'],
    pages: ['stewardship', 'signup'],
    answer: 'The public Stewardship page describes four tiers: Tier 1 Micro-Steward for individual contractors and small-scale sellers; Tier 2 Essential Steward for established small businesses; Tier 3 Strategic Steward for medium enterprises with consistent output; and Tier 4 Foundational Steward for institutional partners and large-scale operators. Each tier has a Liquidity Stake. Confirm the current applicable commitment and full terms with TASARA before making a decision.',
    source: 'Merchant Stewardship page and Terms of Service section 4',
    href: 'stewardship.html'
  },
  {
    id: 'omni-credit',
    title: 'How Omni reaches a member wallet',
    aliases: ['how do i get omni', 'will my tier give me omni', 'does registration add omni', 'how do i receive an allocation', 'why is my wallet empty', 'why is omni not showing in my wallet', 'does the stake convert to omni'],
    keywords: ['omni', 'wallet', 'allocation', 'administrator', 'admin', 'transfer', 'tier', 'stake', 'credit', 'receive', 'empty'],
    pages: ['dashboard-buyer', 'dashboard-seller', 'signup', 'about'],
    answer: 'A Merchant Steward tier does not automatically credit Omni to a wallet. The current TASARA product information says Omni reaches a wallet through an explicit Administrator allocation or an eligible transfer from another member. Wallet eligibility and transfer permissions are enforced by the platform’s backend rules.',
    source: 'FAQ, About page and current wallet implementation',
    href: 'about.html'
  },
  {
    id: 'wallet-access',
    title: 'How to access the wallet',
    aliases: ['where is my wallet', 'how do i open my wallet', 'where can i see my omni', 'how do i check wallet balance'],
    keywords: ['wallet', 'access', 'open', 'balance', 'dashboard', 'sign', 'login', 'account'],
    pages: ['dashboard-buyer', 'dashboard-seller', 'wallet', 'login'],
    answer: 'Sign in to your TASARA account. Your role determines which dashboard opens. On the System Participant or approved Merchant Steward dashboard, open the Omni wallet card to go to your wallet page, where you can see your balance, send and receive Omni, and review your transaction history. A Merchant Steward wallet becomes active once an Administrator approves the application. Administrators use a separate administrator wallet.',
    source: 'Login page and wallet page implementation',
    href: 'login.html'
  },
  {
    id: 'wallet-balance-privacy',
    title: 'Hiding the wallet balance',
    aliases: ['can i hide my balance', 'hide wallet balance', 'is there an eye button', 'how do i conceal my omni balance'],
    keywords: ['hide', 'hidden', 'balance', 'eye', 'privacy', 'wallet', 'conceal'],
    pages: ['dashboard-buyer', 'dashboard-seller', 'wallet'],
    answer: 'Yes. On your wallet page, use the eye button on the balance card to hide or show your Omni amounts. The setting applies to your current browser tab and resets when you sign out or close the tab.',
    source: 'Wallet page implementation',
    href: 'login.html'
  },
  {
    id: 'wallet-send',
    title: 'Sending Omni',
    aliases: ['how do i send omni', 'how do i transfer omni', 'send coin to another member', 'how do i pay another member', 'what do i need to send omni'],
    keywords: ['send', 'transfer', 'omni', 'recipient', 'account', 'number', 'code', 'amount', 'memo'],
    pages: ['dashboard-buyer', 'dashboard-seller', 'wallet'],
    answer: 'Open your wallet page and choose Send. Enter the recipient’s 8-character TASARA account code and an amount of at least 0.001 Omni, with no more than three decimal places. Add an optional note, review the recipient and amount, then confirm. Transfers are permanent TASARA records, so check the recipient carefully: correcting a completed transfer requires an Administrator-approved reversal.',
    source: 'Wallet page and wallet service',
    href: 'login.html'
  },
  {
    id: 'wallet-receive',
    title: 'Receiving Omni',
    aliases: ['how do i receive omni', 'how can someone send me omni', 'what details do i give to receive', 'incoming transfer'],
    keywords: ['receive', 'incoming', 'omni', 'wallet', 'account', 'number', 'transfer', 'allocation'],
    pages: ['dashboard-buyer', 'dashboard-seller', 'wallet'],
    answer: 'Open your wallet page and choose Receive to see your TASARA account code, then share it with the sender. Omni can also be credited through an explicit Administrator allocation where the account is eligible. Incoming transfers appear in your transaction history.',
    source: 'Wallet page and wallet service',
    href: 'login.html'
  },
  {
    id: 'wallet-history',
    title: 'Wallet transaction records',
    aliases: ['where can i see transactions', 'how do i check transaction history', 'show me sent and received', 'where is wallet activity', 'can i see my receipts'],
    keywords: ['transaction', 'history', 'activity', 'record', 'sent', 'received', 'receipt', 'wallet', 'omni'],
    pages: ['dashboard-buyer', 'dashboard-seller', 'wallet'],
    answer: 'Your wallet page has an Activity view listing your sent and received Omni with amounts, dates and references. You can filter and search the list, open any transaction for its details, load older records and export the records you have loaded. For a specific disputed transaction, contact TASARA support and provide only the transaction reference. Never share your password or one-time verification code.',
    source: 'Wallet page implementation',
    href: 'login.html'
  },
  {
    id: 'wallet-transfer-finality',
    title: 'Mistaken or disputed transfers',
    aliases: ['i sent omni to the wrong person', 'can i cancel a transfer', 'can i reverse a transaction', 'my transfer is wrong', 'how do i dispute a transfer'],
    keywords: ['wrong', 'mistake', 'cancel', 'reverse', 'reversal', 'dispute', 'transfer', 'transaction', 'omni'],
    pages: ['dashboard-buyer', 'dashboard-seller', 'wallet', 'contact'],
    answer: 'The wallet explains that confirmed Omni transfers are permanent TASARA records. A correction requires an Administrator-approved reversal; it is not an ordinary cancel button. Contact TASARA support promptly with the transaction reference and a brief explanation. Do not send passwords, authentication codes or identity documents in chat.',
    source: 'Wallet page and wallet reversal service',
    href: 'contact.html'
  },
  {
    id: 'account-number-format',
    title: 'TASARA account code format',
    aliases: ['what is my account number', 'how many characters is my account number', 'is my account number sequential', 'random account code', 'account code starts with a letter', 'what is my account code'],
    keywords: ['account', 'number', 'code', 'eight', 'character', 'alphabet', 'letter', 'sequential', 'random', 'recipient', 'wallet'],
    pages: ['dashboard-buyer', 'dashboard-seller', 'wallet', 'signup'],
    answer: 'TASARA account codes are eight characters long, begin with a letter and are randomly generated rather than issued in registration order. Your code is shown on your wallet page and is used to identify a recipient for transfers. Account codes identify an account; they are not passwords or authentication credentials.',
    source: 'Registration service and account-code registry',
    href: 'login.html'
  },
  {
    id: 'privacy',
    title: 'How TASARA handles member information',
    aliases: ['is my information shared', 'who sees my personal details', 'is my data public', 'what happens to my id document', 'privacy policy'],
    keywords: ['privacy', 'information', 'personal', 'data', 'shared', 'contact', 'identity', 'document', 'id', 'member'],
    pages: ['contact', 'signup', 'about'],
    answer: 'TASARA does not sell personal information. Account details, date of birth, legal acknowledgements, Merchant Steward application information, private identity documents and wallet records are used for account administration, verification, security and platform operations. Approved service providers may process information to host TASARA, store private documents and deliver essential email notifications. Read the Privacy Policy for details. Never post passwords, one-time codes or government ID documents in this chat.',
    source: 'FAQ and Privacy Policy',
    href: 'assets/docs/privacy-policy.pdf'
  },
  {
    id: 'age-eligibility',
    title: 'Who can register',
    aliases: ['who can join tasara', 'minimum age', 'can a child register', 'can minors join', 'can a minor join', 'can under 18s join', 'age requirement', 'am i eligible to create an account'],
    keywords: ['age', '18', 'eligible', 'register', 'account', 'join', 'adult', 'minor', 'minors', 'underage', 'child', 'children'],
    pages: ['signup'],
    answer: 'No. TASARA accounts are available only to people aged 18 or older. Registration requires a date of birth, and the server checks the age requirement before creating the member profile. If you are under 18, do not register.',
    source: 'Terms of Service, section 3',
    href: 'assets/docs/terms-of-service.pdf'
  },
  {
    id: 'operations-location',
    title: 'Where TASARA operates',
    aliases: ['where is tasara available', 'is tasara in abuja', 'is tasara in lagos', 'what countries does tasara operate in', 'where is the pilot'],
    keywords: ['location', 'available', 'operate', 'operating', 'pilot', 'otukpo', 'lagos', 'abuja', 'port', 'harcourt', 'nigeria', 'west', 'africa'],
    pages: ['community', 'about', 'contact'],
    answer: 'TASARA’s website identifies Otukpo, Nigeria as its active pilot location. It describes Lagos, Abuja and Port Harcourt as planned expansion locations, followed by wider West African and Pan-African replication. The expansion locations should be treated as plans, not confirmation that the full service is already operating there.',
    source: 'About, Community and Contact pages',
    href: 'community.html'
  },
  {
    id: 'leadership-company',
    title: 'Who operates TASARA',
    aliases: ['who owns tasara', 'who runs tasara', 'who founded tasara', 'what company is behind tasara', 'who is the founder'],
    keywords: ['company', 'iron', 'mint', 'stewardship', 'limited', 'founder', 'leadership', 'emmanuel', 'lisa', 'administrator'],
    pages: ['about', 'leadership', 'contact'],
    answer: 'TASARA is an initiative and trademark of Iron Mint Stewardship Limited (RC 9380856), a company registered in Nigeria. The website identifies Emmanuel Adakole Michael as the founder and Lisa-Ann Herbert as COO and Chief Administrator of TASARA Africa.',
    source: 'About, Leadership and Contact pages',
    href: 'leadership.html'
  },
  {
    id: 'support-channels',
    title: 'How to contact TASARA',
    aliases: ['how do i contact tasara', 'whatsapp number', 'speak to a real person', 'human support', 'email tasara', 'telegram channel'],
    keywords: ['support', 'contact', 'whatsapp', 'phone', 'email', 'telegram', 'human', 'representative', 'person', 'help'],
    pages: ['contact', 'community'],
    answer: 'You can contact TASARA on WhatsApp at +234 704 019 6666 or by email at tasaraafrica@gmail.com. The community discussion channel is @TasaraHub on Telegram, and official announcements are published at @TasaraOfficial.',
    source: 'FAQ and Contact page',
    href: 'contact.html'
  },
  {
    id: 'merchant-application-status',
    title: 'Checking a Merchant Steward application decision',
    aliases: ['my application is still pending', 'why is my seller application pending', 'how do i know if i was approved', 'was my merchant application accepted', 'how long does approval take'],
    keywords: ['merchant', 'seller', 'application', 'pending', 'approved', 'rejected', 'decision', 'email', 'status', 'dashboard'],
    pages: ['dashboard-seller', 'stewardship', 'signup'],
    answer: 'Your Merchant Steward application remains pending until an authorised Administrator records a decision. TASARA sends an email when the application is received and another when it is approved or rejected. You can also sign in to your seller dashboard to view the latest status. Processing times vary; the dashboard status is the authoritative record.',
    source: 'Merchant Stewardship page and current email notification workflow',
    href: 'dashboard-seller.html'
  },
  {
    id: 'account-email-change',
    title: 'Changing the email address on an account',
    aliases: ['how do i change my email address', 'update my account email', 'change email on tasara', 'i typed the wrong email'],
    keywords: ['change', 'update', 'email', 'address', 'account', 'profile', 'support'],
    pages: ['dashboard-buyer', 'dashboard-seller', 'contact'],
    answer: 'The current TASARA profile editor does not provide a self-service email-address change. Contact TASARA support using the official WhatsApp number or support email. The team may need to verify your identity before updating an account email. Never send your password or one-time code.',
    source: 'Current profile-edit implementation and Contact page',
    href: 'contact.html'
  },
  {
    id: 'partnership',
    title: 'Working with or partnering with TASARA',
    aliases: ['how do i partner with tasara', 'business partnership', 'institutional partnership', 'who do i contact for collaboration'],
    keywords: ['partner', 'partnership', 'collaboration', 'institution', 'organisation', 'business', 'email'],
    pages: ['contact', 'leadership'],
    answer: 'TASARA invites organisations that share its vision to send partnership proposals to tasaraafrica@gmail.com. Include information about your organisation, the kind of collaboration you have in mind and how you believe it could work. The team says proposals are reviewed personally.',
    source: 'Contact page',
    href: 'contact.html'
  },
  {
    id: 'legal-terms',
    title: 'Terms and platform rules',
    aliases: ['where are the terms', 'terms of service', 'what are the rules', 'how are disputes handled', 'what law governs tasara'],
    keywords: ['terms', 'service', 'rules', 'dispute', 'liability', 'law', 'policy', 'agreement', 'legal', 'accept', 'tick', 'omni', 'financial', 'instrument'],
    pages: ['contact', 'signup'],
    answer: 'TASARA’s Terms of Service are available through the legal links at the bottom of the website. They cover account eligibility, required acceptance, the current platform features, Merchant Stewardship, Omni’s network-only restrictions, wallet activity, privacy, acceptable use, disclaimers, disputes and governing law. You must tick to accept the current Terms and Privacy Policy and separately acknowledge that Omni is not a financial instrument and can only be used within TASARA.',
    source: 'Terms of Service',
    href: 'assets/docs/terms-of-service.pdf'
  }
];

export const ASK_TASARA_PAGE_LABELS = {
  home: 'the TASARA homepage',
  about: 'About TASARA',
  'how-it-works': 'How TASARA works',
  stewardship: 'Merchant Stewardship',
  community: 'the TASARA community',
  contact: 'TASARA contact and support',
  leadership: 'TASARA leadership',
  signup: 'TASARA registration',
  login: 'TASARA sign-in',
  'dashboard-buyer': 'your System Participant dashboard',
  'dashboard-seller': 'your Merchant Steward dashboard',
  'dashboard-admin': 'the TASARA Administrator console'
};

export const ASK_TASARA_PAGE_PROMPTS = {
  home: ['What is TASARA?', 'What is Omni?', 'How do I join?'],
  about: ['What is Omni?', 'Is TASARA a marketplace?', 'How does TASARA work?'],
  'how-it-works': ['What features are available now?', 'Is TASARA a marketplace?', 'How does the Omni wallet work?'],
  stewardship: ['What is a Merchant Steward?', 'What are the four tiers?', 'How do I apply?'],
  community: ['Where is TASARA operating?', 'How do I join the community?', 'How can I contact support?'],
  contact: ['How do I contact TASARA?', 'How do I partner with TASARA?', 'How do I become a Merchant Steward?'],
  leadership: ['Who founded TASARA?', 'Who operates TASARA?', 'How can I partner?'],
  signup: ['Is registration free?', 'What documents do sellers need?', 'Who can register?'],
  login: ['Where is my Omni wallet?', 'How do I get sign-in help?', 'How do I contact support?'],
  'dashboard-buyer': ['How do I send Omni?', 'Can Omni leave TASARA?', 'How do I receive Omni?'],
  'dashboard-seller': ['How do I send Omni?', 'Can Omni leave TASARA?', 'What is my application status?'],
  'dashboard-admin': ['What is Omni?', 'How do I contact TASARA?', 'What are the Merchant Steward tiers?']
};
