/**
 * Swizzled from @theme-original/Navbar/Content to lay the desktop navbar out
 * in two rows: logo, search and actions on top, section tabs underneath.
 * Items with `position: 'left'` are the tabs, `position: 'right'` the actions.
 * Below 997px Infima hides the items, the tab row is removed, and what is left
 * is the menu toggle, logo and search.
 */
import React from 'react';
import { useThemeConfig } from '@docusaurus/theme-common';
import {
    splitNavbarItems,
    useNavbarMobileSidebar,
} from '@docusaurus/theme-common/internal';
import NavbarItem from '@theme/NavbarItem';
import NavbarColorModeToggle from '@theme/Navbar/ColorModeToggle';
import SearchBar from '@theme/SearchBar';
import NavbarMobileSidebarToggle from '@theme/Navbar/MobileSidebar/Toggle';
import NavbarLogo from '@theme/Navbar/Logo';
import NavbarSearch from '@theme/Navbar/Search';

function NavbarItems({ items }) {
    return items.map((item, i) => <NavbarItem {...item} key={i} />);
}

export default function NavbarContent() {
    const mobileSidebar = useNavbarMobileSidebar();
    const items = useThemeConfig().navbar.items.filter(
        (item) => item.type !== 'search'
    );
    const [tabs, actions] = splitNavbarItems(items);
    return (
        <div className="navbar__inner dv-navbar">
            <div className="dv-navbar__top">
                <div className="dv-navbar__brand">
                    {!mobileSidebar.disabled && <NavbarMobileSidebarToggle />}
                    <NavbarLogo />
                </div>
                <NavbarSearch className="dv-navbar__search">
                    <SearchBar />
                </NavbarSearch>
                <div className="dv-navbar__actions">
                    <NavbarItems items={actions} />
                    <NavbarColorModeToggle className="dv-navbar__color-mode" />
                </div>
            </div>
            <div className="dv-navbar__tabs">
                <NavbarItems items={tabs} />
            </div>
        </div>
    );
}
