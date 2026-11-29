import Link from "next/link";
import LegalPage, { LEGAL_CONTACT_EMAIL, type LegalSection } from "@/components/legal/LegalPage";

export const metadata = {
  title: "Terms & Conditions",
  description: "The terms that apply when schools, staff and parents use KiddiesCheck.",
  alternates: { canonical: "https://kiddiescheck.org/terms" },
};

const mail = <a href={`mailto:${LEGAL_CONTACT_EMAIL}`}>{LEGAL_CONTACT_EMAIL}</a>;

const SECTIONS: LegalSection[] = [
  {
    id: "agreement",
    title: "About these terms",
    body: (
      <>
        <p>
          These terms are an agreement between you and KiddiesCheck (&ldquo;KiddiesCheck&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;) for the use of
          our website and app (the &ldquo;Service&rdquo;). By creating an account or using the Service, you agree to these terms and to our{" "}
          <Link href="/privacy">Privacy Policy</Link>.
        </p>
        <p>
          If you use KiddiesCheck on behalf of a school, you confirm that you are authorised to accept these terms for that school, and
          &ldquo;you&rdquo; includes the school.
        </p>
      </>
    ),
  },
  {
    id: "service",
    title: "The Service",
    body: (
      <p>
        KiddiesCheck helps schools, teachers and parents record and follow children&rsquo;s learning, including attendance, assessments, report cards,
        computer-based tests, school messaging and an AI learning coach. We may improve, change or retire features over time. If we remove something
        important to your school, we will try to give reasonable notice.
      </p>
    ),
  },
  {
    id: "accounts",
    title: "Accounts and approval",
    body: (
      <>
        <ul>
          <li>You must be at least 18 years old to create an account. Children do not hold accounts; pupils take tests through links their school provides.</li>
          <li>Give accurate information and keep it up to date.</li>
          <li>New registrations are reviewed, and we or the school may approve or decline them. Some roles can only join by invitation from a school.</li>
          <li>Keep your password secret. You are responsible for activity on your account; tell us at once at {mail} if you think it has been misused.</li>
          <li>Accounts are personal. Don&rsquo;t share them or sign in as someone else.</li>
        </ul>
      </>
    ),
  },
  {
    id: "schools",
    title: "Schools' responsibilities",
    body: (
      <>
        <p>Schools that use KiddiesCheck are responsible for:</p>
        <ul>
          <li>having a lawful basis, and parental consent where required, for the pupil information they add;</li>
          <li>deciding who on their staff may access which information, and removing access when someone leaves;</li>
          <li>the accuracy of the records, grades and report cards they publish; and</li>
          <li>complying with the education and data protection laws that apply to them, including the Nigeria Data Protection Act 2023.</li>
        </ul>
      </>
    ),
  },
  {
    id: "acceptable-use",
    title: "Acceptable use",
    body: (
      <>
        <p>When using KiddiesCheck you must not:</p>
        <ul>
          <li>access, or try to access, information about children or schools you are not authorised to see;</li>
          <li>upload anything unlawful, harmful, abusive or discriminatory, or anything that infringes someone else&rsquo;s rights;</li>
          <li>harass, threaten or bully anyone, including through messages and feedback;</li>
          <li>upload viruses or malicious code, or try to disrupt, probe or bypass the Service&rsquo;s security;</li>
          <li>copy, scrape or resell the Service, or use it to build a competing product; or</li>
          <li>use the Service in a way that breaks the law.</li>
        </ul>
        <p>We may remove content or suspend accounts that break these rules, especially to protect children.</p>
      </>
    ),
  },
  {
    id: "content",
    title: "Your content and data",
    body: (
      <>
        <p>
          Schools and users keep ownership of the information and files they put into KiddiesCheck. You give us permission to store, process and display
          that content only as needed to provide, secure and support the Service, as described in our <Link href="/privacy">Privacy Policy</Link>.
        </p>
        <p>
          A school can ask for a copy of its data, or for its data to be deleted, by contacting {mail}. When a school stops using the Service we will
          delete or return its data within a reasonable time, unless the law requires us to keep it.
        </p>
      </>
    ),
  },
  {
    id: "ai",
    title: "AI features",
    body: (
      <p>
        The AI learning coach provides suggestions to support teaching and learning. Its answers can be incomplete or wrong, and they are not
        professional, medical, psychological or legal advice. Use your own judgement, and make decisions about a child together with the people who
        know them.
      </p>
    ),
  },
  {
    id: "fees",
    title: "Fees",
    body: (
      <p>
        Some features may require a paid plan. Prices, billing periods and payment terms are those shown in the app or agreed with your school in
        writing. Unless agreed otherwise or required by law, fees already paid are not refundable. If payment is overdue, we may limit access to paid
        features after giving notice.
      </p>
    ),
  },
  {
    id: "ip",
    title: "Our intellectual property",
    body: (
      <p>
        The KiddiesCheck name, logo, software, design and content (other than your content) belong to KiddiesCheck or its licensors. You may use them
        only as part of using the Service. Feedback and suggestions you send us may be used to improve KiddiesCheck, without any obligation to you.
      </p>
    ),
  },
  {
    id: "availability",
    title: "Availability and changes",
    body: (
      <p>
        We work hard to keep KiddiesCheck available and reliable, but we can&rsquo;t promise it will always be uninterrupted or error-free. We may need to
        pause the Service for maintenance, security or reasons outside our control. Please keep your own copies of anything critical, such as
        published report cards.
      </p>
    ),
  },
  {
    id: "termination",
    title: "Suspension and closing accounts",
    body: (
      <>
        <p>
          You can stop using KiddiesCheck at any time. A school can ask us to close its account and remove its users. We may suspend or close an account
          that breaks these terms, puts children or other users at risk, or is required to be closed by law. Where it is reasonable, we will tell
          you first.
        </p>
        <p>Sections that by their nature should continue (such as ownership, limits of liability and governing law) continue after an account closes.</p>
      </>
    ),
  },
  {
    id: "liability",
    title: "Disclaimers and limits of liability",
    body: (
      <>
        <p>
          The Service is provided &ldquo;as is&rdquo;. To the extent the law allows, we exclude implied warranties, and we are not liable for indirect
          or consequential losses, such as lost profits or lost data, arising from use of the Service.
        </p>
        <p>
          To the extent the law allows, our total liability to a school or user for any claim relating to the Service is limited to the fees that school or
          user paid us in the 12 months before the claim. Nothing in these terms limits liability that cannot be limited by law.
        </p>
      </>
    ),
  },
  {
    id: "indemnity",
    title: "Indemnity",
    body: (
      <p>
        If you or your school use the Service in breach of these terms or the law, for example by adding pupil data without a proper basis, you agree
        to cover reasonable losses and costs we incur as a result.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to these terms",
    body: (
      <p>
        We may update these terms from time to time. We will change the &ldquo;last updated&rdquo; date and, for significant changes, notify account
        holders by email or in the app. If you keep using KiddiesCheck after changes take effect, you accept the updated terms.
      </p>
    ),
  },
  {
    id: "law",
    title: "Governing law",
    body: (
      <p>
        These terms are governed by the laws of the Federal Republic of Nigeria. We will try to resolve any disagreement informally first; if that
        fails, the courts of Lagos State, Nigeria, will have jurisdiction.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Contact us",
    body: (
      <p>
        Questions about these terms? Email {mail} or reach us through our <Link href="/contact-us">contact page</Link>. KiddiesCheck, Lagos, Nigeria.
      </p>
    ),
  },
];

export default function TermsPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      title="Terms & Conditions"
      intro={
        <p>
          These terms explain the rules for using KiddiesCheck, what you can expect from us, and what we expect from schools, staff and parents. We&rsquo;ve
          kept them as clear as we can.
        </p>
      }
      sections={SECTIONS}
      related={{ href: "/privacy", label: "Privacy Policy" }}
    />
  );
}
