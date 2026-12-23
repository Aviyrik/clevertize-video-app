/**
 * Terms, privacy, refunds and acceptable use: the website pages and the window on the log-in screen both show this text.
 * Each section is { h, p: [...], list: [...], after: [...] }. Written to match what the product does today; have a lawyer review it
 * before launch and after any change to providers, payments or data kept.
 */
import { COMPANY } from './company.js';

export const LEGAL_UPDATED = '22 December 2026';
const contact = 'Logged in? Use the Feedback button in the app. Otherwise go to clevercut.app/contact, which shows how to reach us.';

export const TERMS = {
  title: 'CleverCut Terms of Service',
  intro: `These terms cover your use of CleverCut, a service of ${COMPANY.legalName} (“we”, “us”). By creating an account you agree to them.`,
  sections: [
    { h: 'What CleverCut does', p: ['CleverCut turns a brief, a product link or a script into ad scripts and short videos using AI. Results vary with what you ask for. AI can make mistakes, so check every script and video before you publish it, including prices, offers, names and claims.'] },
    { h: 'Your account', p: ['You need a valid email address. Keep your password private and tell us if someone else has used your account. If you use CleverCut for a business, you confirm you are allowed to act for it. You must be 18 or older.'] },
    { h: 'What you own', p: ['You own what you put in: your brief, logo, photos and scripts. As between you and us, you also own the scripts and videos made for your account, and you can use them commercially, including in paid ads. This is subject to the terms of the AI services used to make them.', 'Other people may get similar results from similar briefs. We keep all rights in CleverCut itself: its software, design and name.'] },
    { h: 'What you give us permission to do', p: ['We may store and process what you add, and pass it to the services that run CleverCut, only to provide the service to you, keep it secure and fix problems.'] },
    { h: 'Using it responsibly', p: ['Our Acceptable Use Policy is part of these terms. You are responsible for the ads you publish: that they are truthful, that you have rights to everything shown, and that they carry any AI label the law, an advertising code or a platform asks for.'] },
    { h: 'Credits and payment', p: ['One credit makes one video of up to 30 seconds. A credit is set aside when a video starts and returned if the video fails. Paid plans renew every month or year until you cancel, and unused plan credits carry over while you are subscribed. Credits can’t be exchanged for cash or moved to another account. Prices and taxes are shown before you pay. See the Refund and Cancellation Policy.', 'During early access we may limit how many videos can be made in a day.'] },
    { h: 'Changes and interruptions', p: ['CleverCut depends on other services, so it can be slow or unavailable at times. We may change or remove features. If we make an important change to these terms, we will tell you by email or in the app before it applies.'] },
    { h: 'Closing an account', p: ['You can delete your account at any time in Account settings. This removes your profile, businesses, projects and stored videos, and can’t be undone. We may suspend an account that breaks these terms.'] },
    { h: 'Our responsibility to you', p: ['CleverCut is provided as it is. As far as the law allows, we are not liable for indirect losses such as lost profit or lost business, and our total liability is limited to what you paid us in the 12 months before the claim. Nothing here removes rights you have by law.'] },
    { h: 'Law', p: ['Indian law applies to these terms, and the courts in Bengaluru, Karnataka have jurisdiction.'] },
    { h: 'Contact', p: [contact] },
  ],
};

export const PRIVACY = {
  title: 'CleverCut Privacy Policy',
  intro: `This policy explains what ${COMPANY.legalName} collects when you use CleverCut, why, and what you can do about it.`,
  sections: [
    { h: 'Information we collect', list: [
      'Account details: your name, email address and a scrambled (hashed) password. If you use Google to sign in, we get your name, email address and Google account ID, never your Google password.',
      'Business details: business name, category, location, audience, tone, website and logo.',
      'What you create: briefs, instructions, product photos, scripts, videos and saved projects.',
      'Feedback you send us, with details such as the page you were on.',
      'Technical records: IP address, browser type, times and errors, kept by us and our hosting provider to run and protect the service.',
    ] },
    { h: 'What we use it for', list: ['To write your scripts and make your videos.', 'To sign you in, save your work and count your credits.', 'To send account emails such as verification and password reset.', 'To answer you, fix problems and stop misuse.'], after: ['We don’t sell your personal data and we don’t show ads from other companies in CleverCut.'] },
    { h: 'Who processes it for us', p: ['Some companies handle data so that CleverCut can work. They get only what their job needs:'], list: [
      'Anthropic: writes scripts and reads briefs, product photos and, when you paste a product link, the text of that page.',
      'Our video generation provider: receives the script, product photo and logo to make the video.',
      'Cloudflare: stores finished videos.',
      'Supabase: hosts the database.',
      'Render: runs the application.',
      'Resend: sends account emails.',
      'Google: sign-in, if you choose it, and the fonts on our pages.',
      'Coverr: the background clips on the log-in screen.',
    ] },
    { h: 'Where it is processed', p: ['Several of these companies are outside India, so your data may be processed in other countries. For the current list, or to ask about any of them, write to us.'] },
    { h: 'Who can see your work', p: ['Your projects are private to your account. A few authorised people at Clevertize can see account and video records in order to support users, prevent misuse and run the service. What they change there is logged.'] },
    { h: 'What is kept in your browser', p: ['We use your browser’s storage to keep you signed in, remember your email if you ask us to, save drafts and settings, and hold an invite code or a brief you typed before signing up. Signing in with Google also uses one short-lived cookie. We don’t use advertising or analytics cookies.'] },
    { h: 'How long we keep it', p: ['We keep your data while your account is open. When you delete your account we remove your profile, businesses, projects and stored videos. Backups, security records and records the law requires us to keep may last longer.'] },
    { h: 'Your choices', list: ['See and correct your details in Account settings and My businesses.', 'Download your scripts and videos.', 'Delete your account, which is permanent erasure of the data in it.', 'Ask us for a copy of your data, a correction or a deletion, withdraw consent, or make a complaint.'], after: ['We will reply within 30 days. If you are not satisfied, you can complain to the Data Protection Board of India once it is open to complaints, or to the regulator where you live.'] },
    { h: 'Security', p: ['Traffic is encrypted, passwords are hashed and access is limited to people who need it. No service can promise perfect security. If a breach affects you, we will tell you as the law requires.'] },
    { h: 'Children', p: ['CleverCut is for businesses and is not meant for anyone under 18.'] },
    { h: 'Changes and contact', p: ['We will post changes here and tell you about important ones.', `For privacy questions and complaints: ${contact}`] },
  ],
};

export const REFUNDS = {
  title: 'Refund and Cancellation Policy',
  intro: 'Paid plans are not on sale yet. This policy applies from the day they are.',
  sections: [
    { h: 'If a video fails', p: ['You don’t need to ask. If a video can’t be made, its credit goes back to your balance automatically, even if you have closed the page.'] },
    { h: 'If you were charged by mistake', p: ['If you paid twice, or paid and didn’t get your credits, we will add the credits or refund the payment in full.'] },
    { h: 'If you change your mind', p: ['You can ask for a refund of a plan payment, or of extra videos you bought, within 7 days of paying if none of the credits from that payment have been used. Once one has been used, that payment can’t be refunded, except where the law says otherwise.'] },
    { h: 'If you don’t like a video', p: ['Making a video uses paid computing time, so a finished video uses its credit even if it isn’t what you hoped for. You approve the script before that happens. If the video has a clear fault, such as missing sound or the wrong product, send it to us and we will look at returning the credit.'] },
    { h: 'Cancelling', p: ['You can cancel a plan at any time. It runs to the end of the month or year you have paid for and doesn’t renew. Unused credits from a plan carry over while you are subscribed. Free and invite credits have no cash value.'] },
    { h: 'How to ask', p: [`Log in and use the Feedback button, with the payment date and amount. We reply within 3 working days. Approved refunds go back to the original payment method, usually within 7 working days.`] },
    { h: 'Delivery', p: ['CleverCut is a digital service. Nothing is shipped. Credits appear in your account after payment, and finished videos appear in your projects.'] },
  ],
};

export const ACCEPTABLE_USE = {
  title: 'Acceptable Use Policy',
  intro: 'CleverCut is for honest advertising. These rules apply to everything made with it.',
  sections: [
    { h: 'Don’t make', list: [
      'Ads that mislead: false prices, invented results, fake offers or claims you can’t support.',
      'Fake reviews, testimonials or endorsements.',
      'Videos that copy a real person’s face or voice without their written permission.',
      'Anything that uses someone else’s brand, music, photos or characters without the right to.',
      'Sexual content, content that harms or sexualises children, hate, harassment, threats or graphic violence.',
      'Ads for illegal goods or services, or for regulated ones without the approvals the law asks for.',
      'Political or election messages designed to deceive.',
    ] },
    { h: 'Label AI-made ads when you should', p: ['In India, the Advertising Standards Council’s guidelines ask advertisers to tell people when AI-made content could affect their decision. Platforms have their own rules too. Our guide to AI ad labels explains the basics.'] },
    { h: 'Don’t misuse the service', list: ['Don’t try to get around limits, credits or security.', 'Don’t open extra accounts to collect free credits.', 'Don’t copy, resell or overload the service with automated requests.'] },
    { h: 'What happens if you do', p: ['We may remove content, stop videos or suspend the account, and we will co-operate with lawful requests from authorities.'] },
    { h: 'Report something', p: [`If you see something made with CleverCut that breaks these rules, tell us through clevercut.app/contact with a link and a short explanation.`] },
  ],
};
