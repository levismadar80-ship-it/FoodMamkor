// @ts-check
"use client";

import { createContext, startTransition, useCallback, useContext, useEffect, useRef, useState } from "react";
import { HeartStraight } from "@phosphor-icons/react";
import { afterStreamSettled } from "@/lib/stream-settled";
import { useTranslations } from "next-intl";
import api from "./api";
import { humanCheck } from "./human-check"; // MEH-4467
import { isSessionVerdict } from "./session-verdict";
import { showToast } from "./toast";
import {
  ensureFavoritesLoaded,
  resetFavoritesCache,
} from "./favorites-cache";
import { clearGuestFavorites } from "./guest-favorites"; // MEH-4785
import { mergeGuestFavorites } from "./guest-favorites-merge"; // MEH-4785
import { resetSavedCache } from "./saved-cache"; // MEH-2558
import { resetRestockRequests } from "./restock-requests"; // MEH-4000: «לעדכן אותי» is per account
import { useLaunchCohortTag } from "./launch-cohort";
import { useAccountLocale } from "./account-locale"; // MEH-4467
import { loginLinkBackHere } from "./safe-redirect"; // MEH-4467
import { getPasskeyAssertion } from "./webauthn"; // MEH-3305
import { dropUnknownPasskey, forgetPasskeyDevice, passkeyWasNotLast, rememberPasskeyDevice } from "./owner-passkey"; // MEH-4467

/** MEH-3305: the passkey step was not finished on this device; the login page
 * shows the recovery-code form (the ticket is in `passkeyTicket`). */
export class PasskeyStepRequired extends Error {
  constructor() {
    super("passkey step required");
    this.name = "PasskeyStepRequired";
  }
}
import {
  USER_CITY_CHANGED_EVENT,
  readUserCity,
  seedCityFromProfile,
} from "./use-user-city";
import { forgetPersonalStorage, forgetWhoLeft, lastSignOut, leftOpen, markLeftOpen, markSignedOut } from "./browser-storage"; // MEH-4467
import { clearOrderAgainHint } from "./order-again-hint";
import { currentPushEndpoint } from "./push"; // MEH-4650
import { runSignOutCleanups } from "./sign-out-cleanup";
import { endOrderPushHere, settleOrderPushHere } from "./order-push-sign-out";
import { setViewer } from "./viewer"; // MEH-4467
import { forgetPageUse, pageInUse, pausePage, watchPageUse } from "./page-in-use"; // MEH-4467
import { splitLocale } from "@/i18n/languages";

const AuthContext = createContext(null);

/** The same account, with the same screens. @param {any} a @param {any} b */
const sameAccount = (a, b) =>
  a?.id === b?.id && a?.role === b?.role && (a?.producer_id ?? null) === (b?.producer_id ?? null);

/** MEH-3718: the bootstrap state waits for the streamed reveal, then lands in a transition. */
const publish = (/** @type {() => void} */ update) => afterStreamSettled(() => startTransition(update));

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  // MEH-3172: a token is stored but /auth/me never answered (network, 5xx, a
  // request aborted by a navigation). Not "signed out": the layouts that gate
  // on `user` show a retry state for this instead of pushing /login.
  const [authUnreachable, setAuthUnreachable] = useState(false);
  // MEH-3305: the second step's ticket, while the login page asks for a code.
  const [passkeyTicket, setPasskeyTicket] = useState(null);
  // Goes up on every deliberate sign-out: components/ForgetOnSignOut.jsx drops
  // the pages still in memory, with what the last person typed in them.
  const [signOutCount, setSignOutCount] = useState(0);
  // MEH-4467, for the other tabs: the last sign-out this tab knows of, who it
  // holds (`someone`: it held a person since it was last cleared), and which
  // /auth/me is the latest one asked.
  const signOutSeen = useRef(/** @type {string | null} */ (null));
  const held = useRef({ id: /** @type {string | null} */ (null), user: /** @type {any} */ (null), someone: false, loading: true });
  const lastAsk = useRef(0);
  // refreshUser may run twice at once. Answers count in the order they were asked.
  const refreshes = useRef({ asked: 0, applied: 0 });
  // MEH-4467: her session ended while she was filling something in. `user` stays,
  // so no gate takes the page away, and components/auth/SignInAgain.jsx covers
  // it until the same account signs in. The ref holds who that is.
  const [signInAgain, setSignInAgain] = useState(false);
  const awaited = useRef(/** @type {any} */ (null));
  const t = useTranslations("auth.toasts");
  const tHeart = useTranslations("favorites.button");

  // MEH-434 — keep the Sentry launch_cohort tag in sync with the signed-in
  // user (derived client-side from user.created_at). Observability only.
  useLaunchCohortTag(user);
  useAccountLocale(user);

  // MEH-3828: every update here lands while the page may still be hydrating
  // (a dynamic chunk not yet loaded). An urgent context update that reaches a
  // Suspense boundary still waiting to hydrate makes React drop its server HTML
  // and show the fallback — the route loader (app/[locale]/loading.js until MEH-2109; a nested client Suspense today) — then
  // mount the page again: a full-page flash and ≈ 1.0 CLS about 5 s in on a
  // slow phone. A transition lets hydration finish first (react.dev/errors/421).
  // The cost: consumers see `loading` until every boundary under the provider
  // has been revealed (MEH-3718: lib/stream-settled.js, ~300 ms after the first
  // paint, 5 s at most) and has hydrated (a chunk that fails rejects to its error boundary, so this
  // ends). Every gate is `!loading && !user`, so nobody is sent to /login early.
  // DO NOT set the bootstrap state in loadSession outside startTransition — MEH-3828.
  // MEH-3718: a transition is not enough while a streamed boundary is still
  // queued for its reveal (`$~`, up to ~300 ms after the first paint): React
  // then renders it again in the browser beside the hidden server copy. So the
  // bootstrap state also waits for the reveal (lib/stream-settled.js).
  // (`publish`, at module scope so loadSession depends on nothing that changes.)
  const loadSession = () => {
    lastAsk.current += 1;
    const ask = lastAsk.current;
    const signOutBefore = lastSignOut();
    signOutSeen.current = signOutBefore;
    // She signed out in another tab while this answer was on its way.
    const stale = () => ask !== lastAsk.current || lastSignOut() !== signOutBefore;
    // eslint-disable-next-line no-restricted-syntax -- the session token, read to send a request or pick a code path; it is never painted
    const token = localStorage.getItem("token");
    if (token) {
      api
        .get("/auth/me")
        .then((res) => {
          if (stale()) return;
          publish(() => {
            if (stale()) return;
            setUser(res.data);
            setAuthUnreachable(false);
          });
          // MEH-1485: seed localStorage user_city from the profile city so
          // the personalization stores stop diverging (no-op when
          // localStorage already holds a recent explicit choice).
          seedCityFromProfile(res.data.city);
          ensureFavoritesLoaded();
        })
        .catch((err) => {
          if (stale()) return;
          // MEH-2467: drop the stored session only on a server verdict. A
          // /auth/me that fails because the request never arrived (network,
          // proxy 502/504, a Railway redeploy) is not "token invalid" — the
          // old unconditional removal is how a logged-in admin found the
          // login page with no 401 in any log. On a transient failure the
          // token stays and `user` stays null; the next request's 401 →
          // refresh path (lib/api.js) still lets the server decide.
          // MEH-2467: a 401/403 that Vercel answered itself (a bot challenge)
          // is not a verdict either.
          if (isSessionVerdict(err)) {
            localStorage.removeItem("token");
            localStorage.removeItem("user");
            clearOrderAgainHint();
          } else {
            publish(() => setAuthUnreachable(true));
          }
        })
        .finally(() => publish(() => ask === lastAsk.current && setLoading(false)));
    } else {
      // MEH-1522: a microtask later, outside the effect itself. Under React 19
      // the same transition set synchronously in this mount effect showed the
      // route loader over the hydrating page (AuthHydrationNoFallback.test.jsx,
      // signed-out case: red when synchronous, green with a microtask or a
      // task). Why React 19 treats the two differently is not isolated; the
      // signed-in path already lands after /auth/me answers.
      queueMicrotask(() => publish(() => setLoading(false)));
    }
  };

  // Mount only, as before: a re-run on every render would refetch /auth/me.
  useEffect(() => loadSession(), []);

  // MEH-4467: the counting code leaves out an owner's or an admin's own visits.
  useEffect(() => setViewer(loading || authUnreachable ? undefined : user), [user, loading, authUnreachable]);

  // MEH-3172: the retry button of that state. Back to loading, ask again.
  const retrySession = () => {
    setAuthUnreachable(false);
    setLoading(true);
    loadSession();
  };

  // MEH-156: listen for JWT expiry events fired by the API interceptor.
  // setUser/resetFavoritesCache/showToast are all stable refs — empty deps is correct.
  useEffect(() => {
    const handle = () => {
      if (awaited.current) return; // already asked to sign in again
      if (held.current.id && pageInUse()) {
        awaited.current = held.current.user;
        markLeftOpen(held.current.id);
        pausePage(true);
        setSignInAgain(true);
        return;
      }
      clearOrderAgainHint();
      resetFavoritesCache();
      resetSavedCache();
      resetRestockRequests();
      setUser(null);
      setAuthUnreachable(false);
      showToast.info(t("sessionExpired"), {
        // MEH-3173: fixed id — however many times expiry is announced, one toast.
        id: "session-expired",
        duration: 5000,
        action: { label: t("loginAgainCta"), href: loginLinkBackHere() },
      });
    };
    window.addEventListener("auth:expired", handle);
    return () => window.removeEventListener("auth:expired", handle);
  }, [t]);

  // What this tab itself holds about her: the user, the lists read for her, and
  // what an order sheet or an owner's form keeps in memory.
  const forgetInThisTab = useCallback(() => {
    held.current = { ...held.current, id: null, user: null, someone: false };
    awaited.current = null;
    pausePage(false);
    setSignInAgain(false);
    setPasskeyTicket(null);
    forgetPageUse();
    signOutSeen.current = lastSignOut();
    resetFavoritesCache();
    resetSavedCache();
    resetRestockRequests();
    runSignOutCleanups();
    setUser(null);
    setSignOutCount((count) => count + 1);
    setAuthUnreachable(false);
  }, []);

  // MEH-4467: the session is one per browser, the user in memory is one per
  // tab. She signed out in one tab, and the others kept showing her name and
  // orders until a reload. The browser tells every OTHER tab when `token`
  // changes. `lastSignOut` moved since this tab read its session → a deliberate
  // sign-out, whoever signed in after it. Not moved and no token → her session
  // expired in that tab: the usual «sign in again», and what she is typing stays.
  // A token this tab did not have: somebody signed in there, so ask who.
  const signedInId = user?.id;
  useEffect(() => {
    held.current = { id: signedInId ?? null, user, someone: held.current.someone || Boolean(signedInId), loading };
    if (signedInId) signOutSeen.current = lastSignOut();
  }, [signedInId, user, loading]);
  // Every way in ends here, the ones that store a token themselves included.
  useEffect(() => {
    if (!signedInId) return;
    forgetWhoLeft(signedInId);
  }, [signedInId]);
  // MEH-4650: a sign-out made offline still has to end the order notification.
  useEffect(() => {
    if (loading) return;
    const settlePush = () => settleOrderPushHere(signedInId);
    settlePush();
    window.addEventListener("online", settlePush);
    return () => window.removeEventListener("online", settlePush);
  }, [signedInId, loading]);
  useEffect(() => watchPageUse(), []);
  useEffect(() => () => pausePage(false), []); // the cover goes with this provider, so the pause goes too

  // Somebody signed in while a page waits behind «sign in again», here or in
  // another tab. The same account: the page goes on, with the `user` object it
  // had, because a new one re-runs every effect that reads her data and would
  // refill the form. Another account: everything of the first person goes before
  // the second is shown.
  // `token`: signed in in this tab, not yet stored, so nothing of the first person's
  // page can be sent in the second one's name. Without it: signed in in another tab.
  /** @param {any} me @param {string} [token] */
  const settle = useCallback((me, token) => {
    const waiting = awaited.current;
    const someoneElse = forgetWhoLeft(me.id) || (waiting && waiting.id !== me.id);
    if (someoneElse) {
      forgetPersonalStorage({ thisTabOnly: true });
      clearGuestFavorites();
      // Before the token: the other tabs then read its arrival as «she left» and
      // drop what they still hold of the first person.
      if (token) markSignedOut();
      forgetInThisTab();
    }
    if (token) localStorage.setItem("token", token);
    if (someoneElse || !waiting) {
      setUser(me);
      ensureFavoritesLoaded();
      return;
    }
    if (!sameAccount(waiting, me)) setUser(me);
    awaited.current = null;
    pausePage(false);
    setSignInAgain(false);
  }, [forgetInThisTab]);
  useEffect(() => {
    /** @param {StorageEvent} event */
    const onStorage = (event) => {
      if (event.key !== null && event.key !== "token") return;
      // eslint-disable-next-line no-restricted-syntax -- the session token, read to pick a code path; it is never painted
      const token = localStorage.getItem("token");
      const signedOut = lastSignOut() !== signOutSeen.current;
      const { id, someone, loading: asking } = held.current;
      signOutSeen.current = lastSignOut();
      if (signedOut && someone) {
        forgetPersonalStorage({ thisTabOnly: true });
        forgetInThisTab();
      }
      if (token && awaited.current) {
        api.get("/auth/me").then((res) => { if (awaited.current) settle(res.data); }, () => {});
      } else if (token && (signedOut || (!id && !asking))) {
        if (signedOut && id) setLoading(true); // no gate may read the gap as «signed out»
        loadSession();
      } else if (!token && id && !signedOut) {
        window.dispatchEvent(new CustomEvent("auth:expired"));
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [forgetInThisTab, settle]);

  // MEH-1485: profile↔localStorage bridge (write-back half). Every explicit
  // city choice — home handleCitySelected, /map handleMapCitySelected /
  // LocationModal, settings save — funnels through
  // useUserCity().setCity, which dispatches USER_CITY_CHANGED_EVENT. When a
  // logged-in user makes such a choice, write it back to User.city
  // best-effort (silent, errors swallowed) and refresh context so /settings
  // reflects it. Skips guests (no user) and the seed itself (localCity ===
  // profile city → no redundant PATCH, no loop). Guests + logout leave
  // localStorage untouched.
  useEffect(() => {
    const onCityChanged = () => {
      const localCity = readUserCity();
      if (!user || !localCity || localCity === (user.city || null)) return;
      api
        .patch("/users/me", { city: localCity })
        .then((res) => setUser(res.data))
        .catch(() => { /* the city is saved again on the next sign-in; lib/api.js reports a 5xx to Sentry */ });
    };
    window.addEventListener(USER_CITY_CHANGED_EVENT, onCityChanged);
    return () => window.removeEventListener(USER_CITY_CHANGED_EVENT, onCityChanged);
  }, [user]);

  // MEH-4785: what she saved as a guest moves to the account. Keyed on the
  // user, so it runs after every way of signing in and also on a later page
  // load that finds a save left behind (a dropped request, a tap made before
  // the session was known). Keyed on the id: a profile edit must not re-run it.
  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    mergeGuestFavorites(user).then(({ moved, kept }) => {
      if (kept) {
        showToast.error(t("favoritesNotAllMoved"), { id: "favorites-moved" });
        return;
      }
      if (!moved) return;
      showToast.success(t("favoritesMoved"), {
        id: "favorites-moved",
        icon: <HeartStraight size={18} weight="fill" />,
        action: { label: tHeart("see_list"), href: "/favorites" },
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the id so a profile edit does not move them again; t and tHeart are read when the answer comes
  }, [userId]);

  const afterLogin = async (me) => {
    // The previous browser hint cannot follow a newly published identity.
    clearOrderAgainHint();
    setUser(me);
    ensureFavoritesLoaded();
    return me;
  };

  // MEH-3305: an admin with a passkey gets a ticket instead of a token from
  // /auth/login, /auth/google and /auth/apple. The device is asked right away;
  // if she cancels (or the device is gone) the ticket is kept in memory only
  // and the login page offers a recovery code instead (`passkeyTicket`).
  const finishSignIn = async (data) => {
    let session = data;
    if (data?.passkey_required) {
      let credential;
      try {
        credential = await getPasskeyAssertion(data.options);
      } catch {
        setPasskeyTicket(data.ticket);
        throw new PasskeyStepRequired();
      }
      const res = await api.post("/auth/passkey/login/verify", {
        ticket: data.ticket,
        credential,
      });
      session = res.data;
    }
    setPasskeyTicket(null);
    passkeyWasNotLast(); // loginWithPasskey says otherwise once it is done
    clearOrderAgainHint();
    if (awaited.current || leftOpen()) {
      const { data: again } = await api.get("/auth/me", /** @type {any} */ ({ _ownToken: true, headers: { Authorization: `Bearer ${session.access_token}` } }));
      settle(again, session.access_token);
      return again;
    }
    localStorage.setItem("token", session.access_token);
    const me = await api.get("/auth/me");
    return afterLogin(me.data);
  };

  // MEH-4467: a business owner signs in with her device alone. No account is
  // named here: the device offers the passkeys it holds for this site.
  const loginWithPasskey = async () => {
    const { data: asked } = await api.post("/auth/owner-passkey/login/options");
    const credential = await getPasskeyAssertion(asked.options);
    let res;
    try {
      res = await api.post("/auth/owner-passkey/login/verify", { ticket: asked.ticket, credential });
    } catch (err) {
      // Removed in the settings: this browser and the device stop offering it.
      if (err?.response?.data?.detail?.code === "owner_passkey_unknown") {
        forgetPasskeyDevice();
        await dropUnknownPasskey(asked.options.rpId, credential.id);
      }
      throw err;
    }
    const me = await finishSignIn(res.data);
    rememberPasskeyDevice("last");
    return me;
  };

  const loginWithRecoveryCode = async (code) => {
    const res = await api.post("/auth/passkey/login/recovery", {
      ticket: passkeyTicket,
      code,
    });
    return finishSignIn(res.data);
  };

  const cancelPasskeyStep = () => setPasskeyTicket(null);

  const login = async (email, password) => {
    const res = await api.post("/auth/login", { email, password });
    return finishSignIn(res.data);
  };

  /** @param {Record<string, any>} data @param {Element | null} [host] where a tick box may appear */
  const register = async (data, host = null) => {
    // MEH-328 Chunk D: OWASP anti-enumeration — /auth/register now
    // returns an identical ack body for new-email / password-collision /
    // oauth-collision. No access_token, no auto-login. Caller is the
    // /register page which renders the inbox-check screen on any 200.
    const res = await api.post("/auth/register", data, ...(await humanCheck("signup", host)));
    return res.data;
  };

  // MEH-2080 chunk 2: termsAccepted is the /register checkbox, forwarded so a
  // Google/Apple signup records the same consent as the email path. /login
  // passes nothing; the server only ever writes a true value.
  const loginWithGoogle = async (idToken, { termsAccepted = false } = {}) => {
    const res = await api.post("/auth/google", {
      id_token: idToken,
      terms_accepted: termsAccepted,
    });
    return finishSignIn(res.data);
  };

  const loginWithApple = async (idToken, name, { termsAccepted = false } = {}) => {
    const res = await api.post("/auth/apple", {
      id_token: idToken,
      name,
      terms_accepted: termsAccepted,
    });
    return finishSignIn(res.data);
  };

  // MEH-3248: `body` is { password } or { id_token } — the server re-checks
  // who asks (D15) and refuses admins (B7). On success the browser leaves for
  // the public /account-deleted page BEFORE auth state is cleared: clearing it
  // first made /settings redirect to /login and the confirmation never showed
  // (B3). A full navigation, so no stale in-memory user survives either.
  const deleteAccount = async (body = {}) => {
    await api.post("/auth/me/delete", body);
    markSignedOut();
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    // MEH-2915: same reasoning as logout below, and more plainly so — an
    // account that has just been deleted must not leave an unfinished
    // registration draft behind on the device.
    forgetPersonalStorage();
    clearGuestFavorites(); // MEH-4785: a save that never reached this account must not reach the next one
    resetFavoritesCache();
    resetSavedCache();
    resetRestockRequests();
    await api.post("/auth/logout").catch(() => { /* the account is already deleted; a failed logout only leaves a dead session cookie */ });
    window.location.replace(`${splitLocale(window.location.pathname).prefix}/account-deleted`);
  };

  const logout = () => {
    markSignedOut();
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    // MEH-2915: an unfinished registration draft belongs to the session that
    // was signing out, not to whoever uses the device next — the resume
    // banner would otherwise offer one person's fill back to another.
    //
    // DELIBERATELY NOT on the expiry paths, which end in the same signed-out
    // state: `_expireSession` (lib/api.js) and the 401/403 arm of the
    // bootstrap `/auth/me` above. Those fire while the same person is still
    // sitting in front of the wizard — a token that lapsed mid-fill would eat
    // her work, which is the opposite of what the draft is for. Signing out is
    // a deliberate "I am done here"; an expiry is not.
    forgetPersonalStorage();
    clearGuestFavorites(); // MEH-4785: a save that never reached this account must not reach the next one
    forgetInThisTab();
    endOrderPushHere(user?.id); // MEH-4650: this browser stops getting the business's orders
    api.post("/auth/logout").catch(() => { /* this browser forgot the session already; a failed logout call leaves only a server row that expires */ });
  };

  // MEH-16 — profile update. Backend returns the full UserOut so we
  // refresh context atomically and any subscriber sees the new values.
  const updateProfile = async (patch) => {
    const res = await api.patch("/users/me", patch);
    setUser(res.data);
    return res.data;
  };

  // MEH-16 — password change. 204 No Content on success; no state
  // mutation needed since the JWT is unchanged.
  const changePassword = async (current_password, new_password) => {
    await api.patch("/users/me/password", { current_password, new_password });
  };

  // MEH-143 — after a role upgrade the stored token changes; re-read
  // /auth/me so context reflects the new role immediately.
  // `roleChanged`: the server has just changed what she may open, so the user in
  // memory is known to be wrong. When the read fails, keeping that user told a new
  // owner «no access» on her own dashboard until a reload. Better not to know,
  // as at the first load: the page then offers «try again» (AuthUnreachableState).
  // Without it (a photo, a verified phone) the user in memory is still good.
  const refreshUser = async ({ roleChanged = false } = {}) => {
    // eslint-disable-next-line no-restricted-syntax -- the session token, read to send a request or pick a code path; it is never painted
    const token = localStorage.getItem("token");
    if (!token) return;
    refreshes.current.asked += 1;
    const mine = refreshes.current.asked;
    const signOutBefore = lastSignOut();
    /** @param {any} me @param {boolean} unreachable */
    const apply = (me, unreachable) => {
      // She signed out meanwhile, or a later read has already answered.
      if (lastSignOut() !== signOutBefore || mine < refreshes.current.applied) return;
      refreshes.current.applied = mine;
      setUser(me);
      setAuthUnreachable(unreachable);
    };
    try {
      const res = await api.get("/auth/me");
      apply(res.data, false);
    } catch (/** @type {any} */ error) {
      // eslint-disable-next-line no-restricted-syntax -- the session token, read to pick a code path; it is never painted
      if (!localStorage.getItem("token")) return; // the session ended meanwhile, and lib/api.js has said so
      const verdict = isSessionVerdict(error);
      if (verdict && error.response.status === 401) return; // lib/api.js has announced it
      // Blocked (403), which nothing else announces, is as true as a new role:
      // «try again» then reads the verdict and signs her out, as a page load does.
      if (roleChanged || verdict) apply(null, true);
    }
  };

  // MEH-206 — invalidate all other sessions; backend increments
  // token_version and returns a fresh token for the current device.
  const logoutAllDevices = async () => {
    // MEH-4650: the other devices stop hearing new orders; this one keeps its own.
    const keep = await currentPushEndpoint();
    const res = await api.post("/auth/logout-all-devices", keep ? { keep_endpoint: keep } : undefined);
    localStorage.setItem("token", res.data.access_token);
    // MEH-4467: the other devices are out already. A failed re-read of the
    // profile must not come back to the card as «it did not work».
    await refreshUser();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        authUnreachable,
        retrySession,
        login,
        register,
        loginWithGoogle,
        loginWithApple,
        loginWithPasskey,
        passkeyTicket,
        loginWithRecoveryCode,
        cancelPasskeyStep,
        deleteAccount,
        logout,
        signOutCount,
        signInAgain,
        updateProfile,
        changePassword,
        refreshUser,
        logoutAllDevices,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

// MEH-2618: for components that render for guests AND inside unit tests that
// mount them without the provider (DeliveryChecker's tree). `null` means "no
// provider" and is read exactly like "signed out" — never a throw.
export function useOptionalAuth() {
  return useContext(AuthContext);
}
