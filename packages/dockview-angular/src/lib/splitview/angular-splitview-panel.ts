import {
    SplitviewPanel,
    SplitviewApi,
    PanelViewInitParameters,
    IFrameworkPart,
} from 'dockview';
import {
    AngularRenderer,
    AngularRendererOptions,
} from '../utils/angular-renderer';

export class AngularSplitviewPanel extends SplitviewPanel {
    constructor(
        id: string,
        component: string,
        private readonly rendererOptions: AngularRendererOptions
    ) {
        super(id, component);
    }

    getComponent(): IFrameworkPart {
        const renderer = new AngularRenderer(this.rendererOptions);
        renderer.init({
            params: this._params?.params ?? {},
            api: this.api,
            containerApi: new SplitviewApi(
                (this._params as PanelViewInitParameters).accessor
            ),
        });
        this.element.appendChild(renderer.element);
        return renderer;
    }
}
