import {ChangeDetectionStrategy, Component, inject} from '@angular/core';
import {AuthService} from './auth';
import {Sharing} from './sharing';

/** Join flow for `#/join/<code>`: sign in, confirm, join. */
@Component({
    selector: 'app-join-dialog',
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './join-dialog.html',
})
export class JoinDialog {
    protected readonly sharing = inject(Sharing);
    protected readonly auth = inject(AuthService);

    protected shortId(id: string): string {
        return id.slice(0, 6);
    }
}
