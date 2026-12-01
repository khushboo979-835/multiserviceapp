import Head from "next/head";

export default function TermsOfServicePage() {
  return (
    <>
      <Head>
        <title>Terms of Service - Inisha City Service</title>
        <meta
          name="description"
          content="Official Terms of Service for Inisha City Service mobile app and marketplace platform."
        />
      </Head>
      <main className="min-h-screen bg-slate-50 text-slate-900 py-10 px-4 sm:px-6">
        <div className="max-w-3xl mx-auto bg-white border border-slate-200 rounded-3xl p-6 sm:p-10 shadow-sm space-y-6">
          <div className="border-b border-slate-100 pb-5">
            <span className="inline-block text-xs font-extrabold uppercase tracking-wider bg-red-50 text-red-600 px-3 py-1 rounded-full mb-3">
              Inisha City Service
            </span>
            <h1 className="text-3xl font-black text-slate-900">Terms of Service</h1>
            <p className="text-sm text-slate-500 mt-1">
              Last Updated: December 2026 • Package: com.inishacity.service
            </p>
          </div>

          <section className="space-y-2">
            <h2 className="text-lg font-extrabold text-slate-900">1. Acceptance of Terms</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Welcome to <strong>Inisha City Service</strong>. By accessing or using the Inisha City
              Service Android application, website, doorstep home services, local store delivery, food
              delivery, or grocery ordering features, you agree to comply with and be bound by these
              Terms of Service.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-extrabold text-slate-900">2. User Accounts & Verification</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Customers register and sign in using mobile OTP verification. You are responsible for
              providing accurate delivery addresses, contact phone numbers, and maintaining the
              confidentiality of your account and one-time delivery verification codes (OTP).
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-extrabold text-slate-900">3. Service Bookings & Marketplace Orders</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              All service bookings (Beauty Parlour, Mobile Repair, AC Repair, Electrician, Plumber,
              Home Cleaning, Appliance Repair, Pest Control) and marketplace product/food/grocery
              orders are subject to merchant and admin confirmation and partner availability in your
              serviceable city area. Orders in <strong>Awaiting Approval</strong> or{" "}
              <strong>Approved</strong> status may be cancelled directly by the user before dispatch.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-extrabold text-slate-900">4. Pricing, Payments & Warranty</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Prices displayed in the app include transparent upfront base estimates and applicable
              delivery or packaging charges. Payments may be made via Cash on Delivery (COD) or
              supported UPI/QR options. Eligible repair services include standard genuine-spares
              assurance as detailed on the service screen.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-extrabold text-slate-900">5. Contact & Support</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              For support, order assistance, account deletion requests, or legal queries, reach us at:
            </p>
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-sm text-slate-700 space-y-1">
              <div>
                <strong>Business Name:</strong> Inisha City Service
              </div>
              <div>
                <strong>Email:</strong> inishacitysarvice@gmail.com
              </div>
              <div>
                <strong>Helpline / WhatsApp:</strong> +91 95078 60048
              </div>
            </div>
          </section>
        </div>
      </main>
    </>
  );
}
