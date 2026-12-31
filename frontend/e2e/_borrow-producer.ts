import type { APIRequestContext } from "@playwright/test";
import { pickProducer } from "./flows/_producer-fixture";

/**
 * Module:   _borrow-producer
 * Purpose:  The id of a real business, for a spec that shows a business page of
 *           its own making: the site checks that the id exists before it renders,
 *           and any business will do.
 * Does NOT: answer «none». pickProducer fails on a list that was refused or came
 *           back empty, and never picks another run's temporary business. Eight
 *           visual checks used to skip then, so one 429 turned all of them green
 *           without a picture taken.
 * History:  MEH-4467 (creation).
 */
export async function borrowProducerId(request: APIRequestContext): Promise<string> {
  return String((await pickProducer(request, { label: "any business", matches: () => true })).id);
}
