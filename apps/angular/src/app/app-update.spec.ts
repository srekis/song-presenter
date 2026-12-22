import {TestBed} from '@angular/core/testing';
import {SwUpdate, type VersionEvent} from '@angular/service-worker';
import {Subject} from 'rxjs';
import {AppUpdate, UpdateReload} from './app-update';

const ready = (hash: string) =>
    ({
        type: 'VERSION_READY',
        currentVersion: {hash: 'old'},
        latestVersion: {hash},
    }) as VersionEvent;

function setup(enabled = true) {
    const updates = new Subject<VersionEvent>();
    const unrecoverable = new Subject<{reason: string}>();
    const checkForUpdate = vi.fn().mockResolvedValue(false);
    const reload = vi.fn();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            {
                provide: SwUpdate,
                useValue: {isEnabled: enabled, versionUpdates: updates, unrecoverable, checkForUpdate},
            },
            {provide: UpdateReload, useValue: reload},
        ],
    });
    return {service: TestBed.inject(AppUpdate), updates, unrecoverable, checkForUpdate, reload};
}

describe('AppUpdate', () => {
    it('offers a reload when the service worker reports a ready version', () => {
        const {service, updates, reload} = setup();
        expect(service.available()).toBe(false);

        updates.next(ready('v2'));
        expect(service.available()).toBe(true);

        service.apply();
        expect(reload).toHaveBeenCalledOnce();
    });

    it('hides the notification after dismissing until another version arrives', () => {
        const {service, updates} = setup();
        updates.next(ready('v2'));
        service.dismiss();
        expect(service.available()).toBe(false);

        updates.next(ready('v2'));
        expect(service.available()).toBe(false);

        updates.next(ready('v3'));
        expect(service.available()).toBe(true);
    });

    it('detects a new version via an explicit check', async () => {
        const {service, checkForUpdate} = setup();
        checkForUpdate.mockResolvedValue(true);
        await service.check();
        expect(service.available()).toBe(true);
    });

    it('reloads on an unrecoverable service worker state', () => {
        const {unrecoverable, reload} = setup();
        unrecoverable.next({reason: 'broken'});
        expect(reload).toHaveBeenCalledOnce();
    });

    it('stays inactive when the service worker is disabled', async () => {
        const {service, checkForUpdate} = setup(false);
        await service.check();
        expect(checkForUpdate).not.toHaveBeenCalled();
        expect(service.available()).toBe(false);
    });
});
