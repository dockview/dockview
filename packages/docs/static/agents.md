# Dockview for AI agents

Dockview is a docking layout manager for the web: tabs, groups, split views,
floating groups and popout windows. It supports React, Vue 3, Angular and plain
TypeScript, and has no runtime dependencies.

This page tells an agent where to look. To load reference text in one request,
use these files:

- [llms.txt](https://dockview.dev/llms.txt): short summary, package list and links.
- [llms-full.txt](https://dockview.dev/llms-full.txt): a quickstart for each framework, the main API members and the themes. Start here to write code.

## Choose a package

| Framework | Install | Import from |
| --- | --- | --- |
| React | `npm install dockview-react` | `dockview-react` |
| Vue 3 | `npm install dockview-vue` | `dockview-vue` |
| Angular | `npm install dockview-angular` | `dockview-angular` |
| None (JavaScript or TypeScript) | `npm install dockview` | `dockview` |

Do not import from `dockview-core`. It is an internal package.

## Before you write code

- Check the installed version in the project's `package.json`. Older examples may not match it.
- Since v7, `dockview` is the plain JavaScript package. The React components are in `dockview-react`. Before v7 they were in `dockview`, so many older examples have the wrong import.
- v9 removes some v8 API and changes which keys and clicks close a tab. Check the installed major version, then [Migrating to v9](https://dockview.dev/docs/releases/migrating/migrating-to-v9), before you reuse older code.
- Import the stylesheet once from the package you installed, for example `dockview-react/dist/styles/dockview.css`.
- Give the container a height. Dockview fills its parent, and a parent with no height renders a blank page with no error.
- Give every panel a unique `id`. Its `component` must match a name you registered.
- Save a layout with `api.toJSON()` and restore it with `api.fromJSON()`. Restoring throws if the data is invalid, so handle that case.
- Some features need the commercial `dockview-enterprise` package and a licence key. Their pages carry an "Enterprise" badge. Check [Licensing](https://dockview.dev/docs/overview/licence) before you use one, and tell the user if their project does not already have it.

## Find a page

| Task | Page |
| --- | --- |
| Create a first layout | https://dockview.dev/docs/overview/quickstart |
| Install, including the stylesheet | https://dockview.dev/docs/overview/installation |
| Learn the terms: panel, group, layout | https://dockview.dev/docs/core/overview |
| Register panel components | https://dockview.dev/docs/core/panels/register |
| Add a panel | https://dockview.dev/docs/core/panels/add |
| Customise tabs | https://dockview.dev/docs/core/panels/tabs |
| Choose when panel content is created and kept | https://dockview.dev/docs/core/panels/rendering |
| Set, share out or limit sizes | https://dockview.dev/docs/core/sizing |
| Add a floating group | https://dockview.dev/docs/core/groups/floatingGroups |
| Open a popout window | https://dockview.dev/docs/core/groups/popoutGroups |
| Control drag and drop | https://dockview.dev/docs/core/dnd/overview |
| Listen to events | https://dockview.dev/docs/core/events |
| Save a layout | https://dockview.dev/docs/core/state/save |
| Restore a layout | https://dockview.dev/docs/core/state/load |
| Set a theme | https://dockview.dev/docs/core/theming |
| Set up Enterprise | https://dockview.dev/docs/overview/enterprise-setup |

API reference: [options](https://dockview.dev/docs/api/dockview/options),
[Dockview API](https://dockview.dev/docs/api/dockview/overview),
[panel API](https://dockview.dev/docs/api/dockview/panelApi) and
[group API](https://dockview.dev/docs/api/dockview/groupApi).

Upgrading: [to v7](https://dockview.dev/docs/releases/migrating/migrating-to-v7),
[to v8](https://dockview.dev/docs/releases/migrating/migrating-to-v8) and
[to v9](https://dockview.dev/docs/releases/migrating/migrating-to-v9).

Every page is listed in the [sitemap](https://dockview.dev/sitemap.xml).

## Read the source of a page

The HTML pages show one framework at a time. The source of each guide has the
code for all of them. To get it, replace `https://dockview.dev/docs/` with the
address below and add `.mdx`:

```
https://raw.githubusercontent.com/dockview/dockview/master/packages/docs/docs/
```

For example, the quickstart is at
https://raw.githubusercontent.com/dockview/dockview/master/packages/docs/docs/overview/quickstart.mdx.
This is the `master` branch, so it can describe changes that are not released yet.
The API reference tables are generated when the site is built, so read those pages
as HTML or use the package's TypeScript types.

Complete example projects for each framework are in
https://github.com/dockview/dockview/tree/master/packages/docs/templates/dockview.

## Help

- Bugs and questions: https://github.com/dockview/dockview/issues
- Contact: https://dockview.dev/contact
