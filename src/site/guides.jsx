import React from 'react';

/** Guides: practical articles. Facts taken from elsewhere are listed under `sources` with the date they were checked. */
const Table = ({ caption, head, rows }) => (
  <div className="st-table" tabIndex={0} role="region" aria-label={caption}>
    <table>
      <caption>{caption}</caption>
      <thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{rows.map((r) => <tr key={r[0]}>{r.map((c, i) => (i ? <td key={i}>{c}</td> : <th key={i} scope="row">{c}</th>))}</tr>)}</tbody>
    </table>
  </div>
);

export const GUIDES = [
  {
    slug: 'how-to-write-a-video-ad-brief', date: '2026-12-22', photo: 'guide-brief',
    title: 'How to write a brief for a video ad', description: 'A good video ad brief fits in four lines: what you sell, the offer, who it is for and what to do next. With examples you can copy.',
    summary: 'Four lines are enough. What to put in each, with examples.',
    Body: () => (
      <>
        <p>You don’t need marketing language to brief an ad. You need four plain facts. If a new employee could sell from your brief, it is good enough.</p>
        <h2>The four lines</h2>
        <ol>
          <li><strong>What you sell.</strong> One product or service, not the whole shop. “Hand-embroidered wedding jackets”, not “all types of ethnic and western wear”.</li>
          <li><strong>The offer or the news.</strong> A price, a discount, a launch, a new branch. Include the last date if there is one.</li>
          <li><strong>Who it is for.</strong> Picture one person. “Guests who want to wear it again” gives a story. “Everyone” doesn’t.</li>
          <li><strong>What they should do.</strong> Visit, order, call or book. One action.</li>
        </ol>
        <h2>A weak brief and a better one</h2>
        <blockquote><p>We are a leading chocolate brand with best quality and best price. Make a nice Diwali video.</p></blockquote>
        <p>There is nothing here to show on screen. Compare it with this:</p>
        <blockquote><p>Dark chocolate gift boxes from our kitchen in Bengaluru, ₹1,450 for nine. Order by the 20th for Diwali delivery. For teams sending gifts to clients. Order on our website.</p></blockquote>
        <p>Now there is a box, a price, a deadline and a reason to send it.</p>
        <h2>Things that make the script better</h2>
        <ul>
          <li><strong>One true detail.</strong> “We start at four in the morning” is worth more than “made with love”.</li>
          <li><strong>The doubt customers have.</strong> Is it real silk? Will it feel sticky? Is there parking? The ad can answer it.</li>
          <li><strong>What must never be said.</strong> A competitor’s name, a claim you can’t prove, a price that isn’t final.</li>
          <li><strong>A clear product photo.</strong> Daylight, plain background, label readable.</li>
        </ul>
        <h2>Leave these out</h2>
        <p>Skip camera angles, music and adjectives unless you feel strongly about them. They limit the ideas without making the ad better. You can ask for changes once there is a script to react to.</p>
        <h2>Copy this</h2>
        <blockquote><p>We are launching / offering [product] at [price or offer] until [date]. It is for [one kind of person]. They should [action]. One thing people don’t know: [true detail]. Please never say: [anything off limits].</p></blockquote>
      </>
    ),
  },
  {
    slug: 'video-ad-sizes-instagram-youtube', date: '2026-12-22', photo: 'guide-sizes',
    title: 'Video ad sizes for Instagram and YouTube', description: 'Which shape and length to use for Instagram Reels, Stories, feed and YouTube ads, in one table. Checked in December 2026.',
    summary: 'Which shape and length to choose for each place your ad runs.',
    Body: () => (
      <>
        <p>If you make only one version, make it vertical. It fills the screen on Reels, Stories and Shorts. Add a wide one if you advertise on YouTube, and a square one for feeds.</p>
        <Table caption="Shapes and lengths by placement" head={['Placement', 'Shape', 'Pixels', 'Length']} rows={[
          ['Instagram and Facebook Reels', '9:16 vertical', '1080 × 1920', '15 to 30 seconds is a common choice'],
          ['Instagram Stories', '9:16 vertical', '1080 × 1920', '15 seconds or so'],
          ['Instagram feed', '4:5 recommended, 1:1 also works', '1080 × 1350 or 1080 × 1080', 'Any; shorter is safer'],
          ['YouTube before or during videos', '16:9 wide', '1920 × 1080', '15 seconds recommended; viewers can skip after 5'],
          ['YouTube Shorts', '9:16 vertical', '1080 × 1920', '6 to 60 seconds'],
          ['YouTube bumper', '16:9 wide', '1920 × 1080', '6 seconds or less'],
        ]} />
        <h2>Keep words away from the edges</h2>
        <p>On Reels, the app puts its own buttons and captions over your video. A widely used rule is to keep text and logos out of the top 14%, the bottom 35% and 6% at each side. Meta’s Ads Manager can show you the safe area before you publish.</p>
        <h2>Say the important thing early</h2>
        <p>YouTube viewers can skip most ads after five seconds, and people scroll past Reels faster than that. Put the product or the question in the first shot. Don’t save your name for the end.</p>
        <h2>What CleverCut makes</h2>
        <p>Vertical (9:16), square (1:1) and wide (16:9) videos of 15, 20 or 30 seconds. It does not make 4:5 videos or six-second bumpers. Square works in the feed where 4:5 is recommended.</p>
      </>
    ),
    sources: [
      ['Google Ads Help: video ad specs', 'https://support.google.com/google-ads/answer/17091270?hl=en'],
      ['Google Ads Help: about video ad formats', 'https://support.google.com/google-ads/answer/2375464?hl=en'],
      ['Meta for Developers: Instagram media requirements', 'https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/reference/media-requirements'],
      ['Strike Social: Meta ad specs and safe areas', 'https://strikesocial.com/blog/meta-ad-specs/'],
    ],
  },
  {
    slug: 'ai-ad-labels-india', date: '2026-12-22', photo: 'guide-labels',
    title: 'Do AI-made ads need a label in India?', description: 'What the Advertising Standards Council of India’s guidelines on AI-made content ask advertisers to do from 29 December 2026, in plain English.',
    summary: 'What the new advertising guidelines ask for, in plain English.',
    Body: () => (
      <>
        <p>Sometimes. In September 2026 the Advertising Standards Council of India (ASCI) published guidelines on labelling AI-made content in ads. They apply from 29 December 2026. The test is simple: could someone be misled about something that matters to their decision if you don’t tell them?</p>
        <h2>When to add a label</h2>
        <ul>
          <li>The ad features a virtual influencer or brand ambassador.</li>
          <li>It uses a real person’s face or voice, with their permission, in personalised messages.</li>
          <li>It shows a made-up event or place that affects how people understand the product.</li>
          <li>It demonstrates a product that doesn’t exist yet.</li>
        </ul>
        <h2>When you probably don’t need one</h2>
        <ul>
          <li>Routine edits such as colour correction and noise removal.</li>
          <li>Decoration that has nothing to do with what the product does.</li>
          <li>Effects that are obviously fantasy.</li>
          <li>Written copy, subtitles and translations.</li>
        </ul>
        <h2>What a label can’t fix</h2>
        <p>Some things are not allowed even with a label: invented reviews or endorsements, results the product can’t deliver, a real person’s likeness without consent, and places that don’t exist shown as real to mislead people.</p>
        <h2>What to write</h2>
        <p>ASCI gives “Video created using AI” and “Video enhanced using AI” as acceptable wording. Other clear wording is fine. A label added by the platform can count too.</p>
        <h2>The platforms have rules as well</h2>
        <p>Since 20 February 2026, India’s IT Rules ask online platforms to have AI-made content declared and labelled. When you upload an ad, answer the platform’s question about AI honestly.</p>
        <h2>Our suggestion</h2>
        <p>If a video shows people or places made by AI, label it. It costs you a few words and avoids an argument later.</p>
        <p className="st-note">This is general information, not legal advice. Read the guidelines or ask a lawyer about your own ad.</p>
      </>
    ),
    sources: [
      ['Exchange4media: ASCI issues guidelines on labelling AI-generated ad content', 'https://www.exchange4media.com/advertising-news/asci-issues-guidelines-on-responsible-labelling-of-ai-generated-ad-content-158710.html'],
      ['Khaitan & Co: ASCI guidelines on synthetically generated content', 'https://www.khaitanco.com/sites/default/files/2026-10/Ergo_ASCI%20Guidelines%20on%20SGC%20Labelling_12%2010%202026.pdf'],
      ['Chambers: who must label AI content under the IT Rules 2026', 'https://chambers.com/articles/who-must-label-ai-content-in-india-it-rules-2026'],
    ],
  },
  {
    slug: 'festival-ad-calendar-2027', date: '2026-12-22', photo: 'guide-festivals',
    title: 'Festival ad calendar for India, 2027', description: 'Dates for the main Indian festivals and shopping days in 2027, with when to start your ad for each one.',
    summary: 'The dates to plan around, and when to start each ad.',
    Body: () => (
      <>
        <p>Festive ads work best when they run before people shop, not on the day. We suggest having the video ready about three weeks ahead. That leaves time to test two versions and keep the better one.</p>
        <Table caption="Main festivals and shopping days in 2027" head={['Day', 'Date', 'Have the ad ready by', 'Good for']} rows={[
          ['Republic Day', 'Tue 26 January', '5 January', 'Sales, electronics, apparel'],
          ['Holi', 'Mon 22 March', '1 March', 'Sweets, skincare, clothing'],
          ['Ugadi and Gudi Padwa', 'Wed 7 April', '17 March', 'Homes, gold, vehicles'],
          ['Akshaya Tritiya', 'Sun 9 May', '18 April', 'Jewellery, property'],
          ['Independence Day', 'Sun 15 August', '25 July', 'Sales, Indian brands'],
          ['Raksha Bandhan', 'Tue 17 August', '27 July', 'Gifts, sweets, clothing'],
          ['Ganesh Chaturthi', 'Sat 4 September', '14 August', 'Sweets, homes, decor'],
          ['Onam', 'Sun 12 September', '22 August', 'Clothing, food, jewellery'],
          ['Navratri begins', 'Thu 30 September', '9 September', 'Clothing, vehicles, homes'],
          ['Dussehra', 'Sat 9 October', '18 September', 'Vehicles, electronics'],
          ['Dhanteras', 'Wed 27 October', '6 October', 'Jewellery, utensils, appliances'],
          ['Diwali', 'Fri 29 October', '8 October', 'Almost everything'],
          ['Christmas', 'Sat 25 December', '4 December', 'Bakeries, gifts, travel'],
        ]} />
        <p className="st-note">Lunar festivals can fall a day earlier or later by region. The central government’s holiday list gives Holi as 23 March. Eid dates depend on the moon and are not in the table: Eid al-Fitr is expected around 10 March. Check your local calendar before you print a date.</p>
        <h2>Make it about your customer, not the festival</h2>
        <p>In October every ad has diyas in it. What stands out is a small true moment: who is coming home, what always gets forgotten, who does the work. Write that, then add the offer.</p>
        <h2>Say when the offer ends</h2>
        <p>Give the last order date for delivery as well as the last day of the sale. For sweets and clothes that need stitching, that date matters more than the discount.</p>
      </>
    ),
    sources: [
      ['AstroSage: Hindu holidays 2027', 'https://www.astrosage.com/2027/hindu-holidays-2027.asp'],
      ['Jagannatha Hora: festival calendar 2027', 'https://jagannathhora.com/festival-calendar-2027-hindu-festivals/'],
      ['Federal date calculator: Government of India 2027 list', 'https://fedratecalc.com/hindu-holidays-2027/'],
    ],
  },
];
export const guideBySlug = (slug) => GUIDES.find((g) => g.slug === slug);
