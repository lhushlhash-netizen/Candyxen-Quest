import React from "react";
import type { Metadata } from "next";
import "@fontsource-variable/manrope";
import "@fontsource-variable/jetbrains-mono";
import { ThemeProvider } from "@/components/ThemeProvider";
import { MotionShell } from "@/components/studio3d/MotionShell";
import { SITE_NAME, SITE_TAGLINE, SITE_URL } from "@/lib/config";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: `${SITE_NAME} Quest — ${SITE_TAGLINE}`,
  description:
    "Судалгаа бөглөж, даалгавар биелүүлэн оноо цуглуулж Бэлэн мөнгө (IBAN), Mobile Legends DIAMOND, PUBG UC эсвэл Roblox Robux авдаг Монгол платформ.",
  icons: {
    icon: [
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon.svg", type: "image/svg+xml" },
    ],
    shortcut: "/icon-192.png",
    apple: "/icon-192.png",
  },
  openGraph: {
    title: `${SITE_NAME} Quest — ${SITE_TAGLINE}`,
    description:
      "Судалгаа бөглөж, даалгавар биелүүлэн оноо цуглуулж Бэлэн мөнгө (IBAN), Mobile Legends DIAMOND, PUBG UC эсвэл Roblox Robux авдаг Монгол платформ.",
    url: SITE_URL,
    siteName: `${SITE_NAME} Quest`,
    locale: "mn_MN",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: `${SITE_NAME} Quest — ${SITE_TAGLINE}`,
    description:
      "Судалгаа бөглөж, даалгавар биелүүлэн оноо цуглуулж Бэлэн мөнгө (IBAN), Mobile Legends DIAMOND, PUBG UC эсвэл Roblox Robux авдаг Монгол платформ.",
  },
};

// Zero-FOUC inline script: Pure Black #000000 + Champagne Gold (#e5c17b) default before first paint
const THEME_INIT_SCRIPT = `(function(){try{
  var m=localStorage.getItem('theme_mode_v4')||'dark';
  var d=m==='dark'||(m==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);
  var r=document.documentElement;
  r.classList.toggle('dark',d);
  r.style.colorScheme=d?'dark':'light';
  var h=(localStorage.getItem('theme_accent_v4')||'#e5c17b').toLowerCase();
  if(h==='#e5c17b'||h==='#8f6b29'){
    r.style.setProperty('--accent',d?'#e5c17b':'#8f6b29');
    r.style.setProperty('--accent-hover',d?'#f0d294':'#75561e');
    r.style.setProperty('--accent-soft',d?'rgba(229,193,123,0.11)':'rgba(143,107,41,0.09)');
    r.style.setProperty('--accent-fg',d?'#000000':'#ffffff');
    r.style.setProperty('--accent-text',d?'#e5c17b':'#7c5c20');
    r.style.setProperty('--accent-border',d?'rgba(229,193,123,0.30)':'rgba(143,107,41,0.28)');
    r.style.setProperty('--accent-glow',d?'rgba(229,193,123,0.18)':'rgba(143,107,41,0.14)');
  }else if(h==='#f5f5f7'||h==='#ffffff'||h==='#141413'||h==='#18181b'){
    r.style.setProperty('--accent',d?'#f5f5f7':'#0a0a0a');
    r.style.setProperty('--accent-hover',d?'#e4e4e7':'#262626');
    r.style.setProperty('--accent-soft',d?'rgba(245,245,247,0.09)':'rgba(10,10,10,0.06)');
    r.style.setProperty('--accent-fg',d?'#000000':'#ffffff');
    r.style.setProperty('--accent-text',d?'#f5f5f7':'#0a0a0a');
    r.style.setProperty('--accent-border',d?'rgba(255,255,255,0.24)':'rgba(10,10,10,0.22)');
    r.style.setProperty('--accent-glow',d?'rgba(255,255,255,0.12)':'rgba(10,10,10,0.10)');
  }else if(/^#[0-9a-fA-F]{6}$/.test(h)){
    var x=h.slice(1),rv=parseInt(x.slice(0,2),16),gv=parseInt(x.slice(2,4),16),bv=parseInt(x.slice(4,6),16);
    var rn=rv/255,gn=gv/255,bn=bv/255,mx=Math.max(rn,gn,bn),mn=Math.min(rn,gn,bn),l=(mx+mn)/2,s=0,hu=0;
    if(mx!==mn){var df=mx-mn;s=l>0.5?df/(2-mx-mn):df/(mx+mn);hu=mx===rn?(gn-bn)/df+(gn<bn?6:0):mx===gn?(bn-rn)/df+2:(rn-gn)/df+4;hu/=6;}
    function f(p,q,t){if(t<0)t+=1;if(t>1)t-=1;if(t<1/6)return p+(q-p)*6*t;if(t<1/2)return q;if(t<2/3)return p+(q-p)*(2/3-t)*6;return p;}
    function toHex(huVal,saVal,liVal){
      if(saVal===0){var hx0=Math.round(Math.min(255,Math.max(0,liVal*255))).toString(16).padStart(2,'0');return '#'+hx0+hx0+hx0;}
      var q=liVal<0.5?liVal*(1+saVal):liVal+saVal-liVal*saVal,p=2*liVal-q;
      function hx(n){return Math.round(Math.min(255,Math.max(0,n*255))).toString(16).padStart(2,'0');}
      return '#'+hx(f(p,q,huVal+1/3))+hx(f(p,q,huVal))+hx(f(p,q,huVal-1/3));
    }
    var hl=l>0.18?Math.max(0.08,l-0.08):Math.min(0.88,l+0.1);
    var tl=d?Math.min(0.84,Math.max(0.60,l)):Math.min(0.32,l);
    function ch(v){var c=v/255;return c<=0.03928?c/12.92:Math.pow((c+0.055)/1.055,2.4);}
    var lum=0.2126*ch(rv)+0.7152*ch(gv)+0.0722*ch(bv);
    r.style.setProperty('--accent',h);
    r.style.setProperty('--accent-hover',toHex(hu,s,hl));
    r.style.setProperty('--accent-soft','rgba('+rv+','+gv+','+bv+','+(d?'0.14':'0.09')+')');
    r.style.setProperty('--accent-fg',lum>0.36?'#000000':'#ffffff');
    r.style.setProperty('--accent-text',toHex(hu,Math.min(1,s*(d?0.92:1)),tl));
    r.style.setProperty('--accent-border','rgba('+rv+','+gv+','+bv+','+(d?'0.34':'0.26')+')');
    r.style.setProperty('--accent-glow','rgba('+rv+','+gv+','+bv+','+(d?'0.18':'0.12')+')');
  }
}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="mn"
      suppressHydrationWarning
      className="dark h-full antialiased"
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full relative flex flex-col bg-bg text-text">
        <a
          href="#main-content"
          className="visually-hidden fixed left-3 top-3 z-50 rounded-lg bg-accent px-4 py-2 text-xs font-bold text-accent-fg shadow-lg"
        >
          Үндсэн агуулга руу алгасах
        </a>
        <MotionShell>
          <ThemeProvider>{children}</ThemeProvider>
        </MotionShell>
      </body>
    </html>
  );
}
