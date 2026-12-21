import React from 'react';
import { ArrowUpRight, Facebook, Globe, Wifi } from 'lucide-react';
import tristellarLogoImg from '../../assets/portal/tristellar_logo.png';
import tristellarWebsiteImg from '../../assets/portal/tristellar_pickup1.jpg';
import ricegandaFacebookImg from '../../assets/portal/riceganda_fb.jpg';

const TRISTELLAR_URL = 'https://tristellarcorp.com/';
const RICEGANDA_FB_URL = 'https://www.facebook.com/ricegandapresyongbodega';

export const CaptivePortalWelcomePage: React.FC = () => {
  return (
    <div
      className="min-h-screen flex flex-col lg:grid lg:grid-cols-2 relative bg-[#0a2540]"
      style={{ fontFamily: "'DM Sans', system-ui, -apple-system, sans-serif" }}
    >
      {/* Minimal floating Wi-Fi connected badge */}
      <div className="pointer-events-none fixed top-4 left-1/2 -translate-x-1/2 z-30">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/95 backdrop-blur-md shadow-lg border border-black/10 text-xs font-semibold text-stone-800 whitespace-nowrap">
          <Wifi className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
          <span>Wi-Fi Connected</span>
        </div>
      </div>

      {/* THEME 1: TriStellar Corp. — Signature Golden & Crimson Brand Theme */}
      <section
        aria-label="TriStellar Corporation Website"
        className="relative flex-1 min-h-[50vh] lg:min-h-screen flex items-center justify-center px-6 pt-20 pb-12 sm:px-10 lg:py-16 bg-gradient-to-br from-[#ffe066] via-[#ffcb2e] to-[#f59e0b] text-[#450a0a] overflow-hidden"
      >
        {/* Subtle warm highlight */}
        <div
          className="pointer-events-none absolute -top-24 -left-24 w-80 h-80 rounded-full bg-white/35 blur-3xl"
          aria-hidden="true"
        />

        <a
          href={TRISTELLAR_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="group relative z-10 w-full max-w-md flex flex-col items-center text-center space-y-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b91c1c] rounded-3xl p-2"
        >
          {/* Official logo from tristellarcorp.com */}
          <div className="bg-white/95 rounded-xl px-4 py-2 shadow-md">
            <img
              src={tristellarLogoImg}
              alt="TriStellar Bigas ng Bayan"
              className="h-9 sm:h-10 w-auto object-contain"
            />
          </div>

          {/* Actual website image */}
          <div className="w-full overflow-hidden rounded-2xl border-2 border-white/80 shadow-2xl bg-[#fff8dc] aspect-[5/4]">
            <img
              src={tristellarWebsiteImg}
              alt="TriStellar rice delivery straight from tristellarcorp.com"
              className="w-full h-full object-cover object-center transition-transform duration-500 group-hover:scale-[1.04] motion-reduce:transition-none"
            />
          </div>

          <div className="space-y-1.5">
            <h1
              className="text-3xl sm:text-4xl font-semibold tracking-tight text-[#7f1d1d]"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              TriStellar Corp.
            </h1>
            <p className="text-sm font-medium text-[#7f1d1d]/80">tristellarcorp.com</p>
          </div>

          <span className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#ce0611] text-white text-sm font-bold shadow-lg group-hover:bg-[#a8050e] group-hover:-translate-y-0.5 transition-all">
            <Globe className="w-4 h-4" aria-hidden="true" />
            <span>Visit Website</span>
            <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
          </span>
        </a>
      </section>

      {/* THEME 2: RiceGanda Presyong Bodega — Facebook Blue Theme */}
      <section
        aria-label="RiceGanda Presyong Bodega Facebook Page"
        className="relative flex-1 min-h-[50vh] lg:min-h-screen flex items-center justify-center px-6 py-12 sm:px-10 lg:py-16 bg-gradient-to-br from-[#1877F2] via-[#1266d6] to-[#0b4ea8] text-white overflow-hidden"
      >
        {/* Subtle blue glow */}
        <div
          className="pointer-events-none absolute -bottom-24 -right-24 w-80 h-80 rounded-full bg-sky-300/25 blur-3xl"
          aria-hidden="true"
        />

        <a
          href={RICEGANDA_FB_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="group relative z-10 w-full max-w-md flex flex-col items-center text-center space-y-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white rounded-3xl p-2"
        >
          {/* Theme label */}
          <div className="inline-flex items-center gap-2 bg-white text-[#1877F2] rounded-xl px-4 py-2 shadow-md text-xs font-bold tracking-wider uppercase">
            <Facebook className="w-4 h-4" aria-hidden="true" />
            <span>Official Facebook Page</span>
          </div>

          {/* Actual Facebook page profile image */}
          <div className="w-full overflow-hidden rounded-2xl border-2 border-white/80 shadow-2xl bg-white aspect-[5/4] flex items-center justify-center p-2">
            <img
              src={ricegandaFacebookImg}
              alt="RiceGanda Presyong Bodega official Facebook mascot"
              className="w-full h-full object-contain transition-transform duration-500 group-hover:scale-[1.04] motion-reduce:transition-none"
            />
          </div>

          <div className="space-y-1.5">
            <h2
              className="text-3xl sm:text-4xl font-semibold tracking-tight text-white"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              RiceGanda
            </h2>
            <p className="text-sm font-medium text-blue-100">Presyong Bodega · Facebook</p>
          </div>

          <span className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-white text-[#1877F2] text-sm font-bold shadow-lg group-hover:bg-blue-50 group-hover:-translate-y-0.5 transition-all">
            <Facebook className="w-4 h-4" aria-hidden="true" />
            <span>Open Facebook</span>
            <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
          </span>
        </a>
      </section>
    </div>
  );
};
