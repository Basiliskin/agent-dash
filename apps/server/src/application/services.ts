import type { ServiceView } from '@agent-board/events';
import type { Service, ServiceFile } from './service-ports.js';

/**
 * The services a project ticked, from the files in `services/`. Throws when one of them cannot be used, so its task
 * does not start without the database it expects.
 */
export function projectServices(files: readonly ServiceFile[], ticked: readonly string[]): Service[] {
  return ticked.map((name) => {
    const file = files.find((f) => f.name === name);
    if (file && 'service' in file) return file.service;
    const problem = file ? file.problem : `there is no service file services/${name}.json`;
    throw new Error(`The project's service ${name} cannot be used: ${problem}`);
  });
}

/** Every file in `services/`, as the Projects page's picker lists them: never the admin login. */
export function serviceViews(files: readonly ServiceFile[]): ServiceView[] {
  return files.map((file) => {
    if ('problem' in file) return { name: file.name, problem: file.problem };
    const { description } = file.service;
    return { name: file.name, ...(description === undefined ? {} : { description }) };
  });
}
