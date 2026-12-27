import Link from "next/link";
import LegalPage, { LEGAL_CONTACT_EMAIL, type LegalSection } from "@/components/legal/LegalPage";

export const metadata = {
  title: "Privacy Policy",
  description: "How KiddiesCheck collects, uses and protects information about schools, staff, parents and children.",
  alternates: { canonical: "https://kiddiescheck.org/privacy" },
};

const mail = <a href={`mailto:${LEGAL_CONTACT_EMAIL}`}>{LEGAL_CONTACT_EMAIL}</a>;

const SECTIONS: LegalSection[] = [
  {
    id: "who-we-are",
    title: "Who we are",
    body: (
      <>
        <p>
          KiddiesCheck (&ldquo;KiddiesCheck&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;) provides an online platform that helps schools, teachers and parents
          record and follow children&rsquo;s learning: attendance, assessments, report cards, computer-based tests, school messages and an AI learning coach.
          We are based in Lagos, Nigeria.
        </p>
        <p>
          This policy explains what personal data we handle, why, and the choices and rights you have. It is written with the Nigeria Data Protection
          Act 2023 (&ldquo;NDPA&rdquo;) in mind and applies to our website and the KiddiesCheck app.
        </p>
      </>
    ),
  },
  {
    id: "our-role",
    title: "Our role and your school's role",
    body: (
      <>
        <p>
          <strong>Your school decides what pupil information goes into KiddiesCheck and why.</strong> For pupil records (such as names, classes,
          attendance, scores, report cards and teacher feedback), the school is the data controller and KiddiesCheck processes that data on the
          school&rsquo;s behalf and on its instructions.
        </p>
        <p>
          For account information we need to run the service (such as your name, email address and sign-in details) and for our website, KiddiesCheck
          is the data controller.
        </p>
        <p>If you have a question about a child&rsquo;s records, please contact the school first. We will help the school answer it.</p>
      </>
    ),
  },
  {
    id: "information",
    title: "Information we collect",
    body: (
      <>
        <p>
          <strong>Account information.</strong> Your name, email address, phone number, role (school leader, teacher, parent and so on), the school you
          belong to, your password (stored only in encrypted, hashed form) and an optional profile picture.
        </p>
        <p>
          <strong>School information.</strong> For schools that register: the school&rsquo;s name, location, model, approximate numbers of teachers and
          students, and logo.
        </p>
        <p>
          <strong>Information about children.</strong> Entered by the school, its staff or a parent: name, class, age or grade, photo (if added),
          attendance, assessment scores, test answers and results, report card details, and feedback and remarks from teachers and parents.
        </p>
        <p>
          <strong>Health information about children.</strong> If the school uses health records: allergies and how serious they are, medical
          conditions, medicines, blood group, genotype, dietary needs, the family doctor, notes, and emergency contacts (their names, relationship to
          the child and phone numbers). If the school uses the sick bay log: when a child visited the sick bay, what was wrong, their temperature, what
          was done, medicines given and where the child went next. See &ldquo;Children&rsquo;s health information&rdquo; below.
        </p>
        <p>
          <strong>Parent–teacher meetings.</strong> If the school uses meeting booking: the meeting days it sets up, which teacher each parent booked
          and when, whether the meeting is in person or online, and any note the parent adds for the teacher. The school&rsquo;s leaders and the teacher see
          the booking; other parents only see that a time is taken.
        </p>
        <p>
          <strong>Messages and files.</strong> Announcements, feedback, comments and any files or images you upload, such as notebooks, question
          diagrams and attachments.
        </p>
        <p>
          <strong>AI learning coach.</strong> The questions you ask the AI coach and the information it uses to answer them, which can include
          learning data you are allowed to see.
        </p>
        <p>
          <strong>WhatsApp alerts.</strong> If you agree to receive WhatsApp alerts, we record your WhatsApp number, your consent (including when and
          how you gave it), your alert choices, the messages we send, whether they were delivered or read, and any reply you send, such as STOP.
        </p>
        <p>
          <strong>Security and technical information.</strong> When you sign in we record the time, your IP address and your browser or device type,
          and we count failed sign-in attempts to protect accounts. Our servers also keep standard logs.
        </p>
        <p>
          <strong>Newsletter and contact forms.</strong> Your name and email address for our newsletter, and whatever you tell us when you contact us
          or request a demo.
        </p>
      </>
    ),
  },
  {
    id: "use",
    title: "How we use information",
    body: (
      <>
        <p>We use personal data only to:</p>
        <ul>
          <li>create and secure accounts, confirm email addresses and review new registrations before they are approved;</li>
          <li>provide the service your school uses: recording attendance and assessments, building report cards, running tests, and showing progress to the right people;</li>
          <li>send service emails, such as sign-in codes, approvals, password resets, school announcements and feedback notifications;</li>
          <li>send WhatsApp alerts you have agreed to receive, such as absence alerts, fee reminders and notices that results are ready;</li>
          <li>provide the AI learning coach when you choose to use it;</li>
          <li>keep KiddiesCheck safe, for example by detecting suspicious sign-ins and locking accounts after repeated wrong passwords;</li>
          <li>respond to your questions and support requests;</li>
          <li>send our newsletter to account holders and subscribers, with news, tips and updates for school communities; and</li>
          <li>meet our legal obligations.</li>
        </ul>
        <p>We do not sell personal data, and we do not use children&rsquo;s data for advertising.</p>
      </>
    ),
  },
  {
    id: "newsletter",
    title: "Our newsletter",
    body: (
      <p>
        When you create a KiddiesCheck account, we add your email address to our newsletter so the whole school community hears about news, tips
        and updates. You can unsubscribe at any time with the link at the bottom of every newsletter email. Unsubscribing doesn&rsquo;t affect your
        account, and you will still receive the service emails your account needs, such as sign-in codes and school messages.
      </p>
    ),
  },
  {
    id: "lawful-basis",
    title: "Our lawful bases",
    body: (
      <>
        <p>Under the NDPA we rely on:</p>
        <ul>
          <li><strong>Contract</strong>: to provide the service to you and your school;</li>
          <li><strong>Legitimate interests</strong>: to keep the platform secure, to improve it, and to send our newsletter to members of the school
          communities that use KiddiesCheck, always balanced against your rights;</li>
          <li><strong>Consent</strong>: for newsletter sign-ups from people without an account, where your school relies on consent for particular
          pupil data, and for WhatsApp alerts, which you can turn off at any time; and</li>
          <li><strong>Legal obligation</strong>: where the law requires us to keep or share information.</li>
        </ul>
        <p>
          Schools are responsible for having a lawful basis, and where needed parental consent, for the pupil data they put into KiddiesCheck.
        </p>
      </>
    ),
  },
  {
    id: "children",
    title: "Children's privacy",
    body: (
      <>
        <p>
          KiddiesCheck is used by adults (school staff and parents or guardians). Children do not create their own accounts. Where pupils sit a
          computer-based test, they use a test link provided by their school.
        </p>
        <p>
          We treat children&rsquo;s data with extra care: it is visible only to the people the school allows (for example a child&rsquo;s teachers,
          school leaders and that child&rsquo;s own parents), it is never sold or used for advertising, and we collect only what the service needs.
        </p>
        <p>
          If you believe a child&rsquo;s information has been added without proper permission, contact the school or email us at {mail}.
        </p>
      </>
    ),
  },
  {
    id: "sharing",
    title: "Who can see information",
    body: (
      <>
        <p>
          <strong>Inside your school.</strong> What people can see depends on their role: school leaders see their school, teachers see their classes
          and students, and parents see their own children. Platform administrators and support staff can access data when needed to run and support
          the service.
        </p>
        <p>
          <strong>Service providers.</strong> We use trusted providers to run KiddiesCheck, under agreements that limit how they use the data:
        </p>
        <ul>
          <li>Vercel: website and app hosting;</li>
          <li>MongoDB Atlas: database hosting;</li>
          <li>Cloudinary: storage for images and uploaded files;</li>
          <li>Brevo: sending emails;</li>
          <li>Meta (WhatsApp Business Platform): sending WhatsApp alerts and receiving replies and delivery updates. This includes your phone number
          and the message content, which may include your child&rsquo;s name, school, attendance status, or fee balance;</li>
          <li>Groq: processing questions for the AI learning coach.</li>
        </ul>
        <p>
          <strong>When the law requires it.</strong> We may share information if required by law, or to protect the safety of a child or anyone else.
        </p>
      </>
    ),
  },
  {
    id: "health",
    title: "Children's health information",
    body: (
      <>
        <p>
          Health information is sensitive personal data under the NDPA, so we give it extra protection. The school and the child&rsquo;s parents keep a
          child&rsquo;s health record up to date, and it is there so staff can keep the child safe: to know about an allergy, to give the right medicine, and to
          reach the right person quickly in an emergency.
        </p>
        <ul>
          <li>
            <strong>Who can see it:</strong> the school&rsquo;s leaders and learning specialists, the child&rsquo;s class teacher, the teachers of the
            child&rsquo;s subjects, and the child&rsquo;s own parents. KiddiesCheck support staff cannot open
            health records; KiddiesCheck administrators can, only when needed to run and support the service.
          </li>
          <li>
            <strong>Who can change it:</strong> the school&rsquo;s leaders, learning specialists, the child&rsquo;s teachers and the child&rsquo;s
            own parents. When it changes, the child&rsquo;s teachers are told, and so is the parent (or, if a parent made the change, the school&rsquo;s
            leaders). These alerts say only that the record changed, never what it says.
          </li>
          <li>
            <strong>A record of access:</strong> we log each time someone opens or changes a health record, and which parts changed, and each
            time a teacher prints a class health sheet, but the log never copies the health information itself.
          </li>
          <li>
            <strong>The sick bay log:</strong> staff who can see a child&rsquo;s health record can record sick bay visits and medicine given at
            school. The child&rsquo;s parents can read these entries, and are told when their child is given medicine or has to go home. The
            alert on their phone says only that something happened, not what. Each entry stays with the school that wrote it.
          </li>
          <li>
            <strong>Moving school:</strong> when a child moves to another school that uses KiddiesCheck, their health record goes with them so the
            new school has it from day one. The old school keeps its copy as part of its records.
          </li>
          <li>We never use health information for advertising, and we don&rsquo;t send it to our AI provider.</li>
        </ul>
        <p>
          Schools are responsible for having a lawful basis, such as the consent of the child&rsquo;s parent, or protecting the child&rsquo;s vital
          interests, for recording health information. Emergency contacts should be told that the school holds their details.
        </p>
      </>
    ),
  },
  {
    id: "transfers",
    title: "International transfers",
    body: (
      <p>
        Some of our providers store or process data outside Nigeria. When this happens we rely on the safeguards the NDPA allows, such as adequacy
        decisions or contractual protections, so that your data stays protected.
      </p>
    ),
  },
  {
    id: "ai",
    title: "The AI learning coach",
    body: (
      <>
        <p>
          The AI coach gives suggestions to help teachers and parents support a child. When you use it, your question and the relevant learning data
          you are allowed to see are sent to our AI provider to produce an answer. We don&rsquo;t use this data to build advertising profiles.
        </p>
        <p>
          AI suggestions can be wrong. They are not professional, medical or psychological advice, and decisions about a child should be made by
          the people who know them.
        </p>
      </>
    ),
  },
  {
    id: "retention",
    title: "How long we keep information",
    body: (
      <>
        <p>
          We keep account and school data for as long as the account or the school&rsquo;s subscription is active. Pupil records are kept for as long as
          the school needs them. When a school or user asks us to delete data, or an account is closed, we delete or anonymise it within a reasonable
          time, unless the law requires us to keep it longer.
        </p>
        <p>Deleted accounts may stay in a recoverable state for a short period, so that mistakes can be undone, before being permanently removed.</p>
      </>
    ),
  },
  {
    id: "security",
    title: "How we protect information",
    body: (
      <p>
        We use encrypted connections (HTTPS), hashed passwords, role-based access, account lockout after repeated wrong passwords, and
        administrator approval for new registrations. No system is perfectly secure. If a data breach is likely to put your rights at risk, we will
        notify the people affected and the Nigeria Data Protection Commission as the law requires.
      </p>
    ),
  },
  {
    id: "cookies",
    title: "Cookies and local storage",
    body: (
      <p>
        We use your browser&rsquo;s local storage to keep you signed in and to remember simple preferences, such as your selected school. We do not
        use advertising or tracking cookies. You can clear this storage at any time in your browser settings; you will then need to sign in again.
      </p>
    ),
  },
  {
    id: "rights",
    title: "Your rights",
    body: (
      <>
        <p>Under the NDPA you have the right to:</p>
        <ul>
          <li>be told how your data is used, as in this policy;</li>
          <li>access a copy of your personal data;</li>
          <li>have inaccurate data corrected;</li>
          <li>have your data deleted, or its use restricted, in certain cases;</li>
          <li>receive your data in a portable format;</li>
          <li>object to processing based on legitimate interests;</li>
          <li>withdraw consent, and stop receiving our newsletter at any time using the unsubscribe link in every newsletter email;</li>
          <li>stop WhatsApp alerts at any time by replying STOP or changing your alert choices in your profile. This does not affect your account or
          other service messages; and</li>
          <li>complain to the Nigeria Data Protection Commission (NDPC).</li>
        </ul>
        <p>
          You can update much of your information yourself in your profile. For anything else, email {mail}. For pupil records, we may pass your
          request to the school, which controls that data. We will respond within the time the law allows.
        </p>
      </>
    ),
  },
  {
    id: "changes",
    title: "Changes to this policy",
    body: (
      <p>
        We may update this policy as KiddiesCheck changes. We will change the &ldquo;last updated&rdquo; date above and, for significant changes, let
        account holders know by email or in the app.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Contact us",
    body: (
      <p>
        For privacy questions or requests, email {mail} or write to us through our <Link href="/contact-us">contact page</Link>. KiddiesCheck, Lagos,
        Nigeria.
      </p>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      title="Privacy Policy"
      intro={
        <p>
          Schools and families trust us with information about children. This policy explains, in plain language, what we collect, how we use it and
          how we keep it safe.
        </p>
      }
      sections={SECTIONS}
      related={{ href: "/terms", label: "Terms & Conditions" }}
      lastUpdated="27 December 2026"
    />
  );
}
