import { CompositeDisposable } from '../lifecycle';
import { DockviewComponent } from './dockviewComponent';

export class StrictEventsSequencing extends CompositeDisposable {
    constructor(private readonly accessor: DockviewComponent) {
        super();

        this.init();
    }

    private init(): void {
        const panels = new Set(this.accessor.panels.map(({ id }) => id));
        const groups = new Set(this.accessor.groups.map(({ id }) => id));

        this.addDisposables(
            this.accessor.onDidAddPanel((panel) => {
                if (panels.has(panel.api.id)) {
                    throw new Error(
                        `dockview: Invalid event sequence. [onDidAddPanel] called for panel ${panel.api.id} but panel already exists`
                    );
                } else {
                    panels.add(panel.api.id);
                }
            }),
            this.accessor.onDidRemovePanel((panel) => {
                if (panels.has(panel.api.id)) {
                    panels.delete(panel.api.id);
                } else {
                    throw new Error(
                        `dockview: Invalid event sequence. [onDidRemovePanel] called for panel ${panel.api.id} but panel does not exists`
                    );
                }
            }),
            this.accessor.onDidAddGroup((group) => {
                if (groups.has(group.api.id)) {
                    throw new Error(
                        `dockview: Invalid event sequence. [onDidAddGroup] called for group ${group.api.id} but group already exists`
                    );
                } else {
                    groups.add(group.api.id);
                }
            }),
            this.accessor.onDidRemoveGroup((group) => {
                if (groups.has(group.api.id)) {
                    groups.delete(group.api.id);
                } else {
                    throw new Error(
                        `dockview: Invalid event sequence. [onDidRemoveGroup] called for group ${group.api.id} but group does not exists`
                    );
                }
            })
        );
    }
}
