// @ts-check
/**
 * Module:   prehydration-flags-inline
 * Purpose:  MEH-2233 — two facts that live only in localStorage, published on
 *           <html> before the first paint, so content that depends on them can
 *           be in the server HTML instead of waiting for hydration:
 *             data-cookie-answered — the visitor already answered the cookie
 *               banner (CookieBanner.jsx renders in the first HTML and this
 *               hides it until React takes over);
 *             data-has-token — a stored session (the login form renders in
 *               the first HTML and this hides it while /auth/me decides);
 *             data-friday-mode — Thu 18:00 → Fri 14:00 Israel time, or the
 *               override: the same test as lib/friday-mode.js, so the home
 *               hero line and the Friday strip's slot are right from the first
 *               paint (MEH-3860; FridayModeBeforePaint.test.jsx pins parity);
 *             data-from-map — the URL says ?from=map (MapProducerCard's
 *               link), so the business page's «חזרה למפה» row is in the
 *               server HTML and shows from the first paint instead of
 *               pushing the gallery down after hydration (MEH-3856). The
 *               value is lib/map-view-state.js MAP_REFERRER, written out.
 *             data-greeting — the home hero's greeting (small delight 7,
 *               07/12/2026): a holiday key from the Hebrew calendar (the same
 *               rules as lib/hebrew-holidays.js — HomeGreetingBeforePaint
 *               .test.jsx holds them equal), else morning 05–12, afternoon
 *               12–17, evening 17–22 Israel time; nothing at night. CSS shows
 *               the matching word, so the line is right from the first paint
 *               and never changes after it.
 *             data-saved-city, --saved-city — the city of an earlier visit
 *               (lib/use-user-city.js), as a CSS string, so the city
 *               button offers it («חיפה?») from the first paint (MEH-3080). Not
 *               set when the URL already names a city, or on home when it will restore
 *               «קרוב אליי» (lib/home-near-me.js, 7 days), or in another language (/en): the
 *               stored name is Hebrew, and the English one comes with React.
 *             data-has-cart — a cart younger than 7 days is saved here (the
 *               key and age of lib/order-cart-saved.js), so the bottom bar's
 *               cart is green from the first frame (MEH-4821); lines noted as
 *               gone (`off`) do not count.
 *             data-theme — the visitor's colour theme, «dark» or «system»
 *               (lib/theme-choice.js; light, the default, writes nothing),
 *               so the first frame is already in the chosen colours
 *               (MEH-4353).
 *             data-card-view — «large»: on a phone this visitor chose one
 *               large card in a row (lib/card-view.js; two, the default, writes
 *               nothing), so the list has its shape from the first frame.
 *             data-passkey-device — «added» or «last»: a business owner's
 *               passkey works in this browser (lib/owner-passkey.js), so
 *               /login keeps the room of its button (MEH-4467).
 *           Before, both waited for the JS bundle, and on a phone that put the
 *           LCP at 5.5s (/login) and 6.4s (/map, the banner's text).
 * Does NOT: read or trust the token's value, and it is not a security
 *           boundary: it only hides markup a visitor could see anyway.
 *           The rules that use the flags are in app/globals.css.
 * Related:  lib/cookie-consent.js (key and values), lib/auth-context.js
 *           ("token" key), lib/prehydration-capture-inline.js (same idea).
 * History:  MEH-2233 (creation); MEH-3860 (data-friday-mode); MEH-3856
 *           (data-from-map); MEH-4353
 *           (data-theme); small delight 7 (data-greeting).
 *
 * CSP: script-src already allows 'unsafe-inline' (next.config.js).
 */
import { PREFIXED_LOCALES } from "@/i18n/languages";
import { MARKET_TIME_ZONE } from "@/lib/site-region";  // MEH-4444: the Friday and greeting clocks are the market's

// The Friday-mode clock below is a copy of lib/friday-mode.js (an inline
// script cannot import); FridayModeBeforePaint.test.jsx holds them equal.
// Keys and values are written out, not interpolated: only the market's time
// zone and the language codes, both constants of ours, are spliced into code. PrehydrationFlags.test.jsx pins them to cookie-consent.js and auth.
// It also stops the browser's own submit of a form marked
// data-no-native-submit (the login form): before hydration that would be a GET
// with the password in the URL. React's own onSubmit still runs after
// hydration, because preventDefault does not stop propagation.
// guard-ok: an inline <head> script cannot import israel-date.js (MEH-3860)
export const PREHYDRATION_FLAGS_SCRIPT = `(function(){document.addEventListener("submit",function(e){var f=e.target;if(f&&f.hasAttribute&&f.hasAttribute("data-no-native-submit"))e.preventDefault()},true);try{var d=document.documentElement,s=window.localStorage,c=s.getItem("cookieConsent");if(c==="all"||c==="essential")d.setAttribute("data-cookie-answered","");if(s.getItem("token"))d.setAttribute("data-has-token","");var m=s.getItem("theme");if(m==="dark"||m==="system")d.setAttribute("data-theme",m);if(s.getItem("meh_card_view")==="large")d.setAttribute("data-card-view","large");var k=s.getItem("mehamakor.passkey_device");if((k==="added"||k==="last")&&window.PublicKeyCredential)d.setAttribute("data-passkey-device",k)}catch(e){}try{var S=window.localStorage;for(var i=0;i<S.length;i++){var K=S.key(i);if(K&&K.indexOf("meh_cart_")===0){try{var C=JSON.parse(S.getItem(K));if(C&&typeof C.at==="number"&&Date.now()-C.at<=6048e5&&C.picks&&Object.keys(C.picks).some(function(k){return !(C.off&&C.off.indexOf(k)>=0)})){document.documentElement.setAttribute("data-has-cart","");break}}catch(e){}}}}catch(e){}try{var u=window.localStorage.getItem("user_city"),n=Number(window.localStorage.getItem("mehamakor_home_near_me")),l=null;try{l=JSON.parse(window.localStorage.getItem("user_location"))}catch(e){}if(u&&u.length<=60&&!/^\\/(${PREFIXED_LOCALES.join("|")})(\\/|$)/.test(window.location.pathname)&&!(window.location.pathname==="/"&&isFinite(n)&&n>0&&Date.now()-n<=6048e5&&l&&typeof l.lat==="number"&&typeof l.lng==="number")&&!new URLSearchParams(window.location.search).get("city")){document.documentElement.style.setProperty("--saved-city",JSON.stringify(u));document.documentElement.setAttribute("data-saved-city","")}}catch(e){}try{if(new URLSearchParams(window.location.search).get("from")==="map")document.documentElement.setAttribute("data-from-map","")}catch(e){}try{var o=false;try{o=window.localStorage.getItem("friday_mode_override")==="1"}catch(e){}var p=new Intl.DateTimeFormat("en-US",{timeZone:"${MARKET_TIME_ZONE}",weekday:"short",hour:"2-digit",hourCycle:"h23"}).formatToParts(new Date()),w="",h=0;for(var i=0;i<p.length;i++){if(p[i].type==="weekday")w=p[i].value;if(p[i].type==="hour")h=parseInt(p[i].value,10)}if(o||(w==="Thu"&&h>=18)||(w==="Fri"&&h<14))document.documentElement.setAttribute("data-friday-mode","")}catch(e){}try{var D=864e5,z=new Intl.DateTimeFormat("en-US",{timeZone:"${MARKET_TIME_ZONE}",year:"numeric",month:"numeric",day:"numeric",hour:"2-digit",hourCycle:"h23"}).formatToParts(new Date()),Y=0,M=0,N=0,H=0;for(var i=0;i<z.length;i++){var v=parseInt(z[i].value,10);if(z[i].type==="year")Y=v;if(z[i].type==="month")M=v;if(z[i].type==="day")N=v;if(z[i].type==="hour")H=v}var T=Date.UTC(Y,M-1,N,12),hf=new Intl.DateTimeFormat("en-u-ca-hebrew",{timeZone:"UTC",month:"long",day:"numeric"}),g="",R=[["shana_tova","Tishri",1,-1,1],["chag","Tishri",15,-1,7],["chanuka","Kislev",25,0,7],["tu_bishvat","Shevat",15,0,0],["purim","Adar II",14,0,0],["purim","Adar",14,0,0],["chag","Nisan",15,-1,6],["chag","Sivan",6,-1,0]];for(var j=0;j<R.length&&!g;j++){for(var k=R[j][3];k<=R[j][4];k++){var x=hf.formatToParts(new Date(T-k*D)),mo="",dy=0;for(var q=0;q<x.length;q++){if(x[q].type==="month")mo=x[q].value;if(x[q].type==="day")dy=parseInt(x[q].value,10)}if(mo===R[j][1]&&dy===R[j][2]){g=R[j][0];break}}}if(!g&&Y)g=H>=5&&H<12?"morning":H>=12&&H<17?"afternoon":H>=17&&H<22?"evening":"";if(g)document.documentElement.setAttribute("data-greeting",g)}catch(e){}})();`; // guard-ok: minified inline <head> script, not a list (holiday table of MEH-4418)
