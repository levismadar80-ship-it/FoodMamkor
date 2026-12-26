// @ts-check
/**
 * The city and «סינון» of a list page are in the header's bar (DiscoverySearchBar),
 * not in the page. This draws that bar beside the page under test, fed by what
 * the page registers, so a test presses the button a person presses.
 *   const render = renderWithTopBar("/producers");
 * Header.jsx passes the same props; Header.test.jsx covers that side.
 */
import { render } from "@testing-library/react";
import { vi } from "vitest";
import DiscoverySearchBar from "@/components/DiscoverySearchBar";
import { useHeaderDiscoveryToolbar } from "@/lib/mobile-discovery-toolbar";

/** @param {{ route: string }} props */
export function TopBar({ route }) {
  const toolbar = useHeaderDiscoveryToolbar(route);
  return toolbar ? (
    <DiscoverySearchBar wide showLocation={Boolean(toolbar.onLocation)} toolbar={toolbar}
      locationLabel={toolbar.locationLabel} locationAriaName="city" onLocation={() => toolbar.onLocation?.()}
      savedCity={toolbar.savedCity} searchLabel="search" onSearch={() => {}}
      locationTestId="header-bar-location" searchTestId="header-search" filterTestId="header-filters-button" />
  ) : null;
}

/** @param {string} route @param {import("react").ComponentType<any>} [Outer] another wrapper around both */
export const renderWithTopBar = (route, Outer) => {
  /** @param {{ children: import("react").ReactNode }} props */
  const Wrapper = ({ children }) => {
    const both = <><TopBar route={route} />{children}</>;
    return Outer ? <Outer>{both}</Outer> : both;
  };
  /** @param {import("react").ReactElement} ui */
  return (ui) => render(ui, { wrapper: Wrapper });
};

/** The window is a computer's: every min-width question is answered yes. Undo with vi.unstubAllGlobals(). */
export const asDesktop = () => vi.stubGlobal("matchMedia", (/** @type {string} */ query) => ({
  matches: query.includes("min-width"), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
}));
