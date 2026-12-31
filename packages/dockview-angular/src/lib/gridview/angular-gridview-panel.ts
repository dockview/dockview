import {
    GridviewPanel,
    GridviewApi,
    GridviewComponent,
    GridviewInitParameters,
    IFrameworkPart,
} from 'dockview';
import {
    AngularRenderer,
    AngularRendererOptions,
} from '../utils/angular-renderer';

export class AngularGridviewPanel extends GridviewPanel {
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
            containerApi: new GridviewApi(
                (this._params as GridviewInitParameters)
                    .accessor as GridviewComponent
            ),
        });
        this.element.appendChild(renderer.element);
        return renderer;
    }
}
