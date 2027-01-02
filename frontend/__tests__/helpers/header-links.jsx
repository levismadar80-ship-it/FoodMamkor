// @ts-check
/**
 * «גלו» and «מפה» of the header beside the page under test. A list hands its own
 * map to them (lib/card-view.js offerListMap), so a test reads and presses the
 * one button a person has:
 *   render(<Page />, { wrapper: HeaderLinks("/") }); mapLink().href
 */
import { screen, within } from "@testing-library/react";
import HeaderPageLinks from "@/components/HeaderPageLinks";

/** @param {string} pathname */
export const HeaderLinks = (pathname) => {
  /** @param {{ children: import("react").ReactNode }} props */
  const Wrapper = ({ children }) => <><HeaderPageLinks user={null} pathname={pathname} />{children}</>;
  return Wrapper;
};

/** «מפה» of the header. */
export const mapLink = () => within(screen.getByTestId("header-page-links")).getByRole("link", { name: "nav.map" });
