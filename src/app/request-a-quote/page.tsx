import RequestQuote from "@/components/home-component/RequestQuote";

export const metadata = {
  title: "Book a demo",
  description: "See KiddiesCheck at your school: book a free, no-obligation demo of attendance, assessments, report cards, CBT exams and parent messaging.",
  alternates: { canonical: "https://kiddiescheck.org/request-a-quote" },
};

export default function RequestAQuote() {
  return <RequestQuote />;
}
