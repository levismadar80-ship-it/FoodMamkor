// @ts-check
"use client";

import { useState } from "react";
import Dialog from "@/components/ui/Dialog";
import { Heart, Lock } from "@phosphor-icons/react";
import { useTranslations, useLocale } from "next-intl";
import { formatEventDate } from "@/lib/format-date";
import api from "@/lib/api";
import { useAdminList } from "@/lib/use-admin-list";
import { useAuth } from "@/lib/auth-context";
import { useAdminAction } from "@/lib/use-admin-action";
import AdminRowMenu from "@/components/admin/AdminRowMenu";
import BlockUserConfirm from "@/components/admin/BlockUserConfirm";
import AdminLoadError from "@/components/admin/AdminLoadError";
import { SkeletonTable } from "@/components/Skeleton";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { showToast } from "@/lib/toast";
import PageTitle from "@/components/ui/PageTitle";
import Select from "@/components/ui/Select";
import Pressable from "@/components/ui/Pressable";

export default function AdminUsersPage() {
  const t = useTranslations("admin");
  const locale = useLocale();
  const { user: me } = useAuth();
  const { run, isBusy } = useAdminAction();
  const [search, setSearch] = useState("");
  // The search box filters on submit (Enter / the button), not per keystroke:
  // the read's key holds the submitted text.
  const [submitted, setSubmitted] = useState("");
  const [role, setRole] = useState("all");
  const [expanded, setExpanded] = useState(null);
  const [favorites, setFavorites] = useState({});
  const [confirm, setConfirm] = useState(null); // { userId, userName, userEmail?, action: "promote"|"demote"|"delete" }
  // MEH-3375: the user an admin is about to block; the confirm shows what the
  // block takes down (business + open bookings) before the click.
  const [blockTarget, setBlockTarget] = useState(null);
  // MEH-1046: client-side pagination — slice the already-fetched array. The
  // search/role filters are SERVER-side (load() query params), so `users` is
  // already the filtered result set. Page resets on filter change only, not
  // on every reload (block/promote must not yank the admin back to page 1).
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);


  /** @type {Record<string, string>} */
  const params = {};
  if (submitted) params.search = submitted;
  if (role !== "all") params.role = role;
  // MEH-1656 / MEH-2096 / MEH-4168, now on the shared read (MEH-4467):
  // `loading` = a request in flight, so the rows dim during a reload;
  // `firstLoad` = no answer yet at all, the only time the skeleton shows
  // (keepPreviousData keeps the old rows on screen while a filter loads);
  // a failed read is its own row, never the "no users" row.
  const list = useAdminList("/admin/users", { params, keepPreviousData: true });
  const users = list.rows;
  const loading = list.validating;
  const loadError = Boolean(list.error);
  const load = list.reload;
  const firstLoad = list.loading;

  // MEH-228: role change routes through useAdminAction — per-key in-flight
  // lock (no double-promote) + central error toast (previously the failure was
  // swallowed by the finally). Modal closes on success; on error it stays open
  // for retry while the toast surfaces the reason.
  const applyRole = (id, newRole) =>
    run(`role:${id}`, async () => {
      await api.put(`/admin/users/${id}/role`, { role: newRole });
      load();
      setConfirm(null);
    });

  // MEH-2585: hard delete (DELETE /admin/users/{id}). The backend refuses
  // admins and the super-admin; the menu hides the item for them too. Errors
  // use the central toast so the backend's Hebrew reason is shown.
  const deleteUser = (id) =>
    run(`delete:${id}`, async () => {
      await api.delete(`/admin/users/${id}`);
      load();
      setConfirm(null);
    });

  const toggleBlock = (id) =>
    run(`block:${id}`, async () => {
      const r = await api.post(`/admin/users/${id}/block`);
      if (r.data?.business_hidden) showToast.success(t("users.blocked_hidden"));
      setBlockTarget(null);
      load();
    });

  // MEH-3226: releases a two-no-show rescue-bag block (rescue.py
  // clear_no_show_block). History stays; only the count restarts.
  const clearRescueBlock = (id) =>
    run(`rescue:${id}`, async () => {
      await api.post(`/admin/rescue/users/${id}/clear-block`);
      showToast.success(t("users.rescue.cleared"));
      load();
    });

  // MEH-3735: the same release for the group-buy count (group_buy_pickup.py).
  const clearGroupBuyBlock = (id) =>
    run(`group-buy:${id}`, async () => {
      await api.post(`/admin/group-buys/users/${id}/clear-block`);
      showToast.success(t("users.rescue.cleared"));
      load();
    });

  const toggleExpand = async (u) => {
    if (expanded === u.id) {
      setExpanded(null);
      return;
    }
    setExpanded(u.id);
    if (!favorites[u.id]) {
      const r = await api.get(`/admin/users/${u.id}/favorites`);
      setFavorites({ ...favorites, [u.id]: r.data });
    }
  };

  // MEH-2890: the server says which account is protected (SUPER_ADMIN_EMAIL in
  // Railway). No address lives in the frontend; the backend refuses the role
  // change / delete on its own (admin_extra.is_super_admin).
  const isSuperAdmin = (u) => u.is_super_admin === true;
  // One in-flight key per dialog action: role changes and deletes lock separately.
  const confirmKey = (c) => `${c.action === "delete" ? "delete" : "role"}:${c.userId}`;
  const isMe = (u) => me && u.id === me.id;
  // Refs MEH-4467: only the main admin decides who is an admin and blocks one;
  // the server refuses the rest (account_guards.can_manage_admins). A blocked
  // main admin can still be released by anyone here.
  const canManageAdmins = me?.can_manage_admins === true;
  const canToggleBlock = (u) =>
    isSuperAdmin(u) ? u.is_blocked : u.role !== "admin" || canManageAdmins;

  // MEH-1046: search submit (Enter / button) resets to page 1.
  const searchUsers = () => {
    setPage(1);
    if (search === submitted) load();
    else setSubmitted(search);
  };

  // Clamp so a shrinking result set (e.g. after a reload) never strands the
  // admin on a page past the end. Pure slice — no memoization needed at 500 rows.
  const totalPages = Math.max(1, Math.ceil(users.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pagedUsers = users.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const changePageSize = (size) => {
    setPageSize(size);
    setPage(1);
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <PageTitle kind="tool">{t("users.title")}</PageTitle>
        <span className="text-sm text-muted">{t("users.count", { count: users.length })}</span>
      </div>

      <div className="flex flex-col md:flex-row gap-3">
        <Input inline size="md"
          placeholder={t("users.search_placeholder")}
          aria-label={t("users.search_placeholder")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && searchUsers()}
          className="flex-1"
        />
        <Select inline size="sm"
          value={role}
          onChange={(e) => {
            // A role change reads with the text in the box, as before, and
            // starts from page 1.
            setRole(e.target.value);
            setSubmitted(search);
            setPage(1);
          }}
          aria-label={t("users.columns.role")}
        >
          <option value="all">{t("users.role_filter.all")}</option>
          <option value="consumer">{t("users.role_filter.consumer")}</option>
          <option value="producer">{t("users.role_filter.producer")}</option>
          <option value="admin">{t("users.role_filter.admin")}</option>
        </Select>
        <Button onClick={searchUsers} variant="primary" size="sm">
          {t("common.search")}
        </Button>
      </div>

      <div className="bg-surface border border-border rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          {/* MEH-2426: one card per row below md (globals.css .table-stack). */}
          <table className="table-stack--compact w-full text-sm">
            <thead className="bg-background">
              <tr>
                <th className="text-start px-4 py-3 font-medium text-muted">{t("users.columns.name")}</th>
                <th className="text-start px-4 py-3 font-medium text-muted">{t("users.columns.email")}</th>
                <th className="text-start px-4 py-3 font-medium text-muted">{t("users.columns.city")}</th>
                <th className="text-start px-4 py-3 font-medium text-muted">{t("users.columns.role")}</th>
                <th className="text-start px-4 py-3 font-medium text-muted">{t("users.columns.favorites")}</th>
                <th className="text-start px-4 py-3 font-medium text-muted">{t("users.columns.joined")}</th>
                <th className="text-start px-4 py-3 font-medium text-muted">{t("users.columns.actions")}</th>
              </tr>
            </thead>
            <tbody aria-busy={loading} className={loading && !firstLoad ? "opacity-60 transition-opacity" : undefined}>
              {/* MEH-1656: loading row (copy per admin/category-requests) so the
                  empty row cannot flash while the fetch is in flight. */}
              {firstLoad && (
                // data-route-loader: the footer waits while the first read is
                // in flight (globals.css, MEH-3878), so the rows do not push it.
                <tr data-route-loader="">
                  <td colSpan={7} className="py-2"><SkeletonTable rowsOnly rows={5} cols={7} label={t("common.loading_f")} /></td>
                </tr>
              )}
              {!firstLoad && loadError && (
                <tr>
                  <td colSpan={7} className="py-6">
                    <AdminLoadError onRetry={load} testId="admin-users-load-error" />
                  </td>
                </tr>
              )}
              {!firstLoad && !loadError && users.length === 0 && (
                <tr>
                  <td colSpan={7} className="text-center py-8 text-muted">{t("users.empty")}</td>
                </tr>
              )}
              {!firstLoad && pagedUsers.map((u) => (
                <>
                  <tr key={u.id} className={`border-t ${u.is_blocked ? "bg-danger-50" : ""}`}>
                    <td className="px-4 py-3 font-medium" data-cell="primary">{u.name}</td>
                    <td className="px-4 py-3 text-muted text-xs [overflow-wrap:anywhere]" data-label={t("users.columns.email")}>{u.email}</td>
                    <td className="px-4 py-3 text-muted" data-label={t("users.columns.city")} data-empty={u.city ? undefined : ""}>{u.city || "—"}</td>
                    <td className="px-4 py-3" data-label={t("users.columns.role")}>
                      <div className="flex items-center gap-2 flex-wrap">
                        {/* Role badge */}
                        {u.role === "admin" ? (
                          isSuperAdmin(u) ? (
                            <>
                              <span className="text-compact px-2 py-0.5 rounded-full bg-green-50 text-primary font-medium">
                                {t("users.roles.admin")}
                              </span>
                              <span className="text-compact px-2 py-0.5 rounded-full bg-warning-100 text-accent font-medium">
                                {t("users.roles.admin_protected")}
                              </span>
                            </>
                          ) : (
                            <span className="text-compact px-2 py-0.5 rounded-full bg-green-50 text-primary font-medium">
                              {t("users.roles.admin")}
                            </span>
                          )
                        ) : (
                          <span className="text-compact px-2 py-0.5 rounded-full bg-background-alt text-fg-muted">
                            {u.role === "producer" ? t("users.roles.producer") : t("users.roles.consumer")}
                          </span>
                        )}

                        {u.rescue_blocked && (
                          <span
                            className="text-compact px-2 py-0.5 rounded-full bg-danger-100 text-danger-700"
                            data-testid="admin-user-rescue-blocked"
                          >
                            {t("users.rescue.blocked_badge", { count: u.rescue_active_no_shows })}
                          </span>
                        )}

                        {u.email_undeliverable && (
                          <span
                            className="text-compact px-2 py-0.5 rounded-full bg-warning-100 text-accent"
                            data-testid="admin-user-email-bounced"
                          >
                            {t("users.email_bounced_badge")}
                          </span>
                        )}

                        {u.group_buy_blocked && (
                          <span
                            className="text-compact px-2 py-0.5 rounded-full bg-danger-100 text-danger-700"
                            data-testid="admin-user-group-buy-blocked"
                          >
                            {t("users.group_buy.blocked_badge", { count: u.group_buy_active_no_shows })}
                          </span>
                        )}

                        {/* Promote/demote moved to the actions-cell overflow menu (MEH-1023). */}

                        {/* Tooltip for protected super-admin row */}
                        {isSuperAdmin(u) && (
                          <span className="text-muted inline-flex" title={t("users.actions.protected_title")}>
                            <Lock size={14} weight="fill" aria-hidden="true" />
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-muted text-xs" data-label={t("users.columns.favorites")} data-empty={u.favorites_count ? undefined : ""}>
                      <Pressable onClick={() => toggleExpand(u)} className="inline-flex min-h-touch min-w-touch items-center justify-center gap-1 md:min-h-8 md:min-w-8 hover:text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-muted/35 hover:decoration-current">
                        {u.favorites_count}
                        <Heart size={14} weight="fill" className="text-danger-500" aria-hidden="true" />
                      </Pressable>
                    </td>
                    <td className="px-4 py-3 text-muted text-xs" data-label={t("users.columns.joined")}>
                      {formatEventDate(u.created_at, locale, { day: "numeric", month: "numeric", year: "numeric" })}
                    </td>
                    <td className="px-4 py-3" data-cell="actions">
                      <div className="flex items-center gap-2">
                        {/* Routine action stays inline */}
                        {canToggleBlock(u) && <Pressable
                          // MEH-3375: unblocking stays one click; blocking asks first.
                          onClick={() => (u.is_blocked ? toggleBlock(u.id) : setBlockTarget(u))}
                          disabled={isBusy(`block:${u.id}`)}
                          className={`inline-flex min-h-touch items-center text-xs px-2 py-1 rounded-lg md:min-h-8 disabled:opacity-50 disabled:cursor-not-allowed ${
                            u.is_blocked
                              ? "bg-danger-100 text-danger-700"
                              : "text-muted hover:text-danger-600"
                          }`}
                        >
                          {u.is_blocked ? t("users.actions.unblock") : t("users.actions.block")}
                        </Pressable>}
                        {/* Privilege-escalation actions in the overflow menu (MEH-1023).
                            Guards reuse isSuperAdmin/isMe — same conditions as before. */}
                        <AdminRowMenu
                          ariaLabel={t("users.actions.menu_aria")}
                          items={[
                            ...(u.rescue_blocked
                              ? [{
                                  key: "clear-rescue-block",
                                  label: t("users.actions.clear_rescue_block"),
                                  onSelect: () => clearRescueBlock(u.id),
                                }]
                              : []),
                            ...(u.group_buy_blocked
                              ? [{
                                  key: "clear-group-buy-block",
                                  label: t("users.actions.clear_group_buy_block"),
                                  onSelect: () => clearGroupBuyBlock(u.id),
                                }]
                              : []),
                            // MEH-3376: an account with a linked business is
                            // never offered «קידום לאדמין» — the server refuses
                            // it (409), and an owner must not become an admin.
                            ...(canManageAdmins && u.role !== "admin" && !u.producer_id
                              ? [{
                                  key: "promote",
                                  label: t("users.actions.promote"),
                                  onSelect: () => setConfirm({ userId: u.id, userName: u.name, action: "promote" }),
                                }]
                              : []),
                            ...(canManageAdmins && u.role === "admin" && !isSuperAdmin(u) && !isMe(u)
                              ? [{
                                  key: "demote",
                                  label: t("users.actions.demote"),
                                  tone: "danger",
                                  onSelect: () => setConfirm({ userId: u.id, userName: u.name, action: "demote" }),
                                }]
                              : []),
                            ...(u.role !== "admin" && !isSuperAdmin(u) && !isMe(u)
                              ? [{
                                  key: "delete",
                                  label: t("users.actions.delete"),
                                  tone: "danger",
                                  onSelect: () =>
                                    setConfirm({ userId: u.id, userName: u.name, userEmail: u.email, action: "delete" }),
                                }]
                              : []),
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                  {expanded === u.id && favorites[u.id] && (
                    <tr key={u.id + "-fav"} className="border-t bg-background/30">
                      <td colSpan={7} className="px-6 py-3 text-xs">
                        <p className="font-medium mb-2">{t("users.favorites.of", { name: u.name })}</p>
                        {favorites[u.id].length === 0 ? (
                          <p className="text-muted">{t("users.favorites.empty")}</p>
                        ) : (
                          <ul className="space-y-1">
                            {favorites[u.id].map((f) => (
                              <li key={f.producer_id} className="inline-flex items-center gap-1">
                                <Heart size={12} weight="fill" className="text-danger-500" aria-hidden="true" />
                                {f.producer_name}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  )}
                </>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* MEH-1046: pagination controls. Prev/next are text buttons in flex flow —
          direction-neutral, no physical positioning (rtl.md logical-props rule). */}
      {users.length > 0 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-sm">
          <label className="flex items-center gap-2 text-muted">
            {t("users.pagination.page_size")}
            <Select inline size="xs"
              value={pageSize}
              onChange={(e) => changePageSize(Number(e.target.value))}
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </Select>
          </label>
          <div className="flex items-center gap-3">
            <Pressable
              onClick={() => setPage(currentPage - 1)}
              disabled={currentPage === 1}
              className="min-h-touch px-3 py-1.5 rounded-md border border-border md:min-h-8 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-background-alt transition"
            >
              {t("users.pagination.prev")}
            </Pressable>
            <span className="text-muted">
              {t("users.pagination.page_of", { page: currentPage, total: totalPages })}
            </span>
            <Pressable
              onClick={() => setPage(currentPage + 1)}
              disabled={currentPage === totalPages}
              className="min-h-touch px-3 py-1.5 rounded-md border border-border md:min-h-8 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-background-alt transition"
            >
              {t("users.pagination.next")}
            </Pressable>
          </div>
        </div>
      )}

      {/* Confirmation modal.
          MEH-2268: this is the dialog that admin/reviews/page.jsx and
          admin/content/page.js each describe, in their own comments, as
          MIRRORING — and it was the only one of the three without
          role="dialog" / aria-modal / aria-labelledby, and without Escape.
          The copies were improved and the original was not, so a screen reader
          announced nothing here and the 12e spec had to reach this modal
          through its Hebrew copy while reaching the other two by role. */}
      {blockTarget && (
        <BlockUserConfirm
          key={blockTarget.id}
          user={blockTarget}
          busy={isBusy(`block:${blockTarget.id}`)}
          onConfirm={() => toggleBlock(blockTarget.id)}
          onClose={() => setBlockTarget(null)}
        />
      )}
      {confirm && (
        // MEH-3096: the shared Dialog owns overlay, focus trap and Escape;
        // Escape / overlay click stay guarded while the change is in flight.
        <Dialog
          labelledBy="role-confirm-title"
          size="sm"
          dismissible={!isBusy(confirmKey(confirm))}
          onClose={() => setConfirm(null)}
          className="space-y-4"
        >
            <p id="role-confirm-title" className="font-medium text-base">
              {confirm.action === "delete"
                ? t("users.confirm.delete", { name: confirm.userName, email: confirm.userEmail })
                : confirm.action === "promote"
                  ? t("users.confirm.promote", { name: confirm.userName })
                  : t("users.confirm.demote", { name: confirm.userName })}
            </p>
            <div className="flex gap-3 justify-start">
              <Button
                variant={confirm.action === "promote" ? "primary" : "danger"}
                size="sm"
                disabled={isBusy(confirmKey(confirm))}
                onClick={() =>
                  confirm.action === "delete"
                    ? deleteUser(confirm.userId)
                    : applyRole(confirm.userId, confirm.action === "promote" ? "admin" : "consumer")
                }
              >
                {isBusy(confirmKey(confirm))
                  ? t("users.confirm.submitting")
                  : confirm.action === "delete"
                    ? t("users.actions.delete")
                    : t("users.confirm.confirm")}
              </Button>
              {/* Deliberately NOT guarded by isBusy: an explicit cancel stays
                  available while the PUT is open. The guard belongs on the
                  ambiguous dismissal (Escape), not on the deliberate one. */}
              <Pressable data-autofocus
                onClick={() => setConfirm(null)}
                className="min-h-touch md:min-h-0 px-4 py-2 rounded-full text-sm border border-border text-muted hover:bg-background-alt transition"
              >
                {t("common.cancel")}
              </Pressable>
            </div>
        </Dialog>
      )}
    </div>
  );
}
