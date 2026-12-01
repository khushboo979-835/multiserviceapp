import Head from "next/head";

export default function PrivacyPolicyPage() {
  return (
    <>
      <Head>
        <title>Privacy Policy - Inisha City Service</title>
        <meta
          name="description"
          content="Privacy Policy for Inisha City Service mobile application and marketplace."
        />
      </Head>
      <main className="min-h-screen bg-slate-50 text-slate-900 py-10 px-4 sm:px-6">
        <div className="max-w-3xl mx-auto bg-white border border-slate-200 rounded-3xl p-6 sm:p-10 shadow-sm space-y-6">
          <div className="border-b border-slate-100 pb-5">
            <span className="inline-block text-xs font-extrabold uppercase tracking-wider bg-red-50 text-red-600 px-3 py-1 rounded-full mb-3">
              Inisha City Service
            </span>
            <h1 className="text-3xl font-black text-slate-900">Privacy Policy</h1>
            <p className="text-sm text-slate-500 mt-1">
              Last Updated: December 2026 • Package: com.inishacity.service
            </p>
          </div>

          <section className="space-y-2">
            <h2 className="text-lg font-extrabold text-slate-900">1. Information We Collect</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              We collect only the information needed to deliver doorstep services and orders: your
              name, mobile number (for OTP authentication), saved delivery addresses, and optional GPS
              location coordinates when you select your service/delivery location.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-extrabold text-slate-900">2. How We Use Information</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Your details are used strictly to process bookings and orders, assign verified delivery
              partners or technicians, generate invoices, and provide real-time status updates. We do
              not sell your personal information to third parties.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-extrabold text-slate-900">3. Data Deletion & Contact</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              You may request deletion of your account and personal data anytime by emailing{" "}
              <strong>inishacitysarvice@gmail.com</strong> or contacting{" "}
              <strong>+91 95078 60048</strong>.
            </p>
          </section>
        </div>
      </main>
    </>
  );
}
