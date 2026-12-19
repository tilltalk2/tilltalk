import { Logo, AppIcon, PoweredBy, useBrandSite } from '../lib/brand.jsx';
import { Link } from 'react-router-dom';

export const SUPPORT_EMAIL = 'tilltalk2@gmail.com';
const UPDATED = '19 December 2026';

function Doc({ title, children }) {
  useBrandSite();
  return (
    <div className="legal">
      <header className="lhead"><Link to="/" className="brand" aria-label="TillTalk home"><Logo h={36} /></Link><Link to="/login" className="chip">Log in</Link></header>
      <article>
        <h1>{title}</h1>
        <p className="mut">Last updated: {UPDATED}</p>
        {children}
        <p className="mut" style={{ marginTop: 40 }}>Questions: <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> · <Link to="/privacy">Privacy policy</Link> · <Link to="/terms">Terms of use</Link></p>
      </article>
    </div>
  );
}

// /privacy
export function Privacy() {
  return (
    <Doc title="Privacy policy">
      <p>TillTalk is billing and customer-messaging software for shops in India. This policy explains what information TillTalk holds, why, where it is kept, and the choices you have. It is written to follow India's Digital Personal Data Protection Act, 2023 (DPDP Act) and the Information Technology Act, 2000.</p>

      <h2>1. Who is responsible for what</h2>
      <ul>
        <li><b>Shop owners</b> decide which customers to add and what to send them. For their customers' information, the shop is the <i>data fiduciary</i> under the DPDP Act.</li>
        <li><b>TillTalk</b> stores and processes that information only to provide the service to the shop, as the shop's <i>data processor</i>. We do not sell it, rent it, or use it for our own marketing.</li>
        <li>For information about shop owners and their staff (their login and account), TillTalk is the data fiduciary.</li>
      </ul>

      <h2>2. What we collect</h2>
      <ul>
        <li><b>Shop and login details:</b> shop name, type, city, GSTIN, UPI ID, owner and staff names and mobile numbers, and an encrypted password (we never see passwords).</li>
        <li><b>Business records the shop enters:</b> bills, products, prices, stock, purchases, suppliers, expenses, cash book, staff attendance and salary entries.</li>
        <li><b>Customers of the shop:</b> name, mobile number, and optionally birthday, address, GSTIN, measurements or eye-test records (only where the shop uses those tools), purchase history, loyalty points, wallet balance, and whether they agreed to receive offers.</li>
        <li><b>Technical information:</b> basic logs (such as IP address and time of a request) kept by our hosting providers for security, and small data stored in your browser to keep you logged in and to let bills be made offline. We use no advertising or tracking cookies.</li>
      </ul>

      <h2>3. Why we use it</h2>
      <ul>
        <li>To run the service: make bills, track stock and dues, show reports, and prepare messages the shop chooses to send.</li>
        <li>To keep accounts secure, prevent misuse, and fix problems.</li>
        <li>To bill shops for their plan and add-ons, and to contact shop owners about their account.</li>
        <li>To meet legal duties, such as tax records or lawful requests from authorities.</li>
      </ul>

      <h2>4. Messages to customers</h2>
      <ul>
        <li>Bills, reminders and offers are opened in the shop's own WhatsApp (or SMS) and sent by the shop. When the shop taps Send, the message and the customer's number go to WhatsApp, which handles them under its own privacy policy.</li>
        <li>Offers are only listed for customers who agreed to receive them, at the counter or by scanning the shop's QR code. Any customer can ask the shop to stop (for example by replying STOP); the shop marks them in TillTalk and they get no more offers.</li>
      </ul>

      <h2>5. Where the data is kept, and who helps us</h2>
      <ul>
        <li><b>Database:</b> Supabase, in its Mumbai (India) region, on Amazon Web Services. Daily backups are kept for a limited time.</li>
        <li><b>App hosting:</b> Vercel serves the app's pages. It does not hold shops' business records.</li>
        <li><b>Optional features:</b> if a shop uses "Fill from a photo of the bill", the photo is sent to an AI service (Anthropic) only to read it, and is not kept by TillTalk. Public pages (online shop, booking, customer page) show only what the shop chose to publish, or what belongs to that customer.</li>
        <li>We share information with others only when the law requires it, or with the shop's own instruction.</li>
      </ul>

      <h2>6. How we protect it</h2>
      <p>Each shop's data is walled off from every other shop inside the database. Connections are encrypted (https). Staff see only what their role allows, and sensitive actions (cancelled bills, big discounts, price changes, refunds) are recorded with a name and can alert the owner. No system is perfectly secure; if a breach affects your data, we will inform you and the Data Protection Board as the law requires.</p>

      <h2>7. How long we keep it</h2>
      <p>For as long as the shop's account is active. When a shop asks to close its account, we delete its data within 30 days, except what the law requires us to keep, and except backup copies, which expire on their own. Shops can download a full Excel backup of their data at any time.</p>

      <h2>8. Your rights</h2>
      <ul>
        <li><b>Shop owners and staff:</b> you can see and correct your details in the app, download your data, and ask us to delete your account.</li>
        <li><b>Customers of a shop:</b> please contact the shop first: they can correct or remove your details and stop messages. You can also see your bills on the link the shop sends you. If the shop doesn't help, write to us and we will act on the shop's behalf where the law allows.</li>
        <li>You can withdraw consent to offers at any time; withdrawing doesn't affect bills already made.</li>
        <li>You may nominate another person to exercise these rights if you are unable to.</li>
      </ul>

      <h2>9. Children</h2>
      <p>TillTalk is a tool for businesses and is not meant for use by children. Shops should not add a child's details without a parent's consent (for example, school fees are recorded against the parent's mobile number).</p>

      <h2>10. Grievance officer</h2>
      <p>For any complaint or request about personal data, write to our Grievance Officer at <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>. We reply within 7 days and resolve within 30 days. If you're not satisfied, you may approach the Data Protection Board of India.</p>

      <h2>11. Changes</h2>
      <p>If we change this policy in a way that matters, we will show a notice in the app before the change takes effect.</p>
    </Doc>
  );
}

// /terms
export function Terms() {
  return (
    <Doc title="Terms of use">
      <p>These terms apply to every shop and person using TillTalk. By registering a shop or logging in, you agree to them.</p>

      <h2>1. The service</h2>
      <p>TillTalk provides billing, stock, GST reports, customer records, reminders, offers and related tools, used in a web browser or as an installed app. Features depend on your plan and add-ons. We may improve or change features over time; we will not remove a paid feature during a period you have already paid for.</p>

      <h2>2. Your account</h2>
      <ul>
        <li>Give correct shop details. The owner is responsible for everything done under the shop's logins, including staff logins they create.</li>
        <li>Keep passwords private. Tell us at once if you think someone else has used your account.</li>
        <li>New shops are reviewed before they are switched on. We may refuse or suspend an account that gives false details or misuses the service.</li>
      </ul>

      <h2>3. Plans, add-ons and payment</h2>
      <ul>
        <li>Prices are shown in the app and on our website, in Indian rupees. Yearly plans and add-ons cost 10 months' price for 12 months of use.</li>
        <li>Free trials end on the date shown; nothing is charged automatically. You pay by UPI and send the reference number; the plan or add-on starts once we confirm the payment.</li>
        <li>Fees already paid are not refunded for unused time, except where the law requires, or where we stop the service for reasons that are not your fault.</li>
        <li>We may change prices with at least 30 days' notice in the app. A new price applies from your next payment.</li>
        <li>Prices may be subject to GST, as shown on our invoice.</li>
      </ul>

      <h2>4. Your responsibilities</h2>
      <ul>
        <li><b>Tax and records:</b> TillTalk helps you prepare GST bills and reports, but you are responsible for the correctness of your prices, GST rates, HSN codes and filings. Check reports with your accountant.</li>
        <li><b>Messages:</b> send offers only to customers who agreed to receive them, stop when they ask, and follow WhatsApp's business and commerce policies and the law on unsolicited messages.</li>
        <li><b>Customers' information:</b> collect only what you need, keep it accurate, and use it only for your shop, as required by the DPDP Act.</li>
        <li><b>Lawful use:</b> do not use TillTalk for anything illegal, to sell prohibited goods, to cheat customers (for example fake bills), or to try to access other shops' data or break the system.</li>
      </ul>

      <h2>5. Your data</h2>
      <p>Your shop's records belong to you. You can download a full backup at any time. We handle personal data as described in our <Link to="/privacy">privacy policy</Link>. If you close your account, download your backup first; we delete the data within 30 days of closing.</p>

      <h2>6. Availability</h2>
      <p>We work to keep TillTalk running at all times, with offline billing for short internet outages, but we cannot promise it will never be interrupted, for example during maintenance or problems at our providers. Keep regular backups of important records.</p>

      <h2>7. Liability</h2>
      <p>TillTalk is provided "as is". To the extent the law allows, we are not liable for indirect losses such as lost profits or business, and our total liability for any claim is limited to the fees you paid us in the 12 months before the claim. Nothing in these terms limits rights you have under consumer protection law that cannot be limited.</p>

      <h2>8. Suspension and closing</h2>
      <p>You may stop using TillTalk and ask us to close your account at any time. We may suspend an account for unpaid fees after reminders, or at once for serious misuse, and will give access to download data where it is lawful and safe to do so.</p>

      <h2>9. Law and disputes</h2>
      <p>These terms are governed by the laws of India. Please write to us first so we can try to resolve any problem; if a dispute can't be resolved, it will go to the courts with jurisdiction over TillTalk's place of business.</p>

      <h2>10. Contact</h2>
      <p>Write to <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.</p>
    </Doc>
  );
}
