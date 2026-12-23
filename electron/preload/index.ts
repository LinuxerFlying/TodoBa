import { contextBridge, ipcRenderer } from 'electron';

const api = {
  ping: () => ipcRenderer.invoke('ping'),
  appVersion: () => ipcRenderer.invoke('app:version'),
  todos: {
    list: () => ipcRenderer.invoke('todos:list'),
    read: (id: string) => ipcRenderer.invoke('todos:read', { id }),
    create: (data: unknown) => ipcRenderer.invoke('todos:create', { data }),
    update: (id: string, patch: unknown) =>
      ipcRenderer.invoke('todos:update', { id, patch }),
    delete: (id: string) => ipcRenderer.invoke('todos:delete', { id }),
    batchUpdate: (ids: string[], patch: unknown) =>
      ipcRenderer.invoke('todos:batchUpdate', { ids, patch }),
    versions: (id: string) => ipcRenderer.invoke('todos:versions', { id }),
    readVersion: (id: string, version: string) =>
      ipcRenderer.invoke('todos:readVersion', { id, version }),
    rollback: (id: string, version: string) =>
      ipcRenderer.invoke('todos:rollback', { id, version }),
    onChange: (cb: (payload: unknown) => void) => {
      const handler = (_e: unknown, payload: unknown) => cb(payload);
      ipcRenderer.on('vault:changed', handler);
      return () => ipcRenderer.removeListener('vault:changed', handler);
    }
  },
  settings: {
    get: (key: string) => ipcRenderer.invoke('settings:get', { key }),
    set: (key: string, value: unknown) =>
      ipcRenderer.invoke('settings:set', { key, value })
  },
  vault: {
    pick: () => ipcRenderer.invoke('vault:pick'),
    scan: () => ipcRenderer.invoke('vault:scan'),
    onSwitched: (cb: (payload: unknown) => void) => {
      const handler = (_e: unknown, payload: unknown) => cb(payload);
      ipcRenderer.on('vault:switched', handler);
      return () => {
        ipcRenderer.removeListener('vault:switched', handler);
      };
    }
  },
  auth: {
    status: () => ipcRenderer.invoke('auth:status'),
    setup: (username: string, password: string) =>
      ipcRenderer.invoke('auth:setup', { username, password }),
    login: (username: string, password: string) =>
      ipcRenderer.invoke('auth:login', { username, password }),
    reset: () => ipcRenderer.invoke('auth:reset')
  },
  reminders: {
    list: () => ipcRenderer.invoke('reminders:list'),
    snooze: (id: string, until: string) =>
      ipcRenderer.invoke('reminders:snooze', { id, until }),
    complete: (id: string) => ipcRenderer.invoke('reminders:complete', { id }),
    clear: (id: string) => ipcRenderer.invoke('reminders:clear', { id }),
    onFired: (cb: (payload: unknown) => void) => {
      const handler = (_e: unknown, payload: unknown) => cb(payload);
      ipcRenderer.on('reminder:fired', handler);
      return () => ipcRenderer.removeListener('reminder:fired', handler);
    },
    onOpen: (cb: (payload: unknown) => void) => {
      const handler = (_e: unknown, payload: unknown) => cb(payload);
      ipcRenderer.on('reminder:open', handler);
      return () => ipcRenderer.removeListener('reminder:open', handler);
    },
    onOpenCenter: (cb: () => void) => {
      const handler = () => cb();
      ipcRenderer.on('reminder:open-center', handler);
      return () => {
        ipcRenderer.removeListener('reminder:open-center', handler);
      };
    }
  },
  app: {
    getAutoLaunch: () => ipcRenderer.invoke('app:getAutoLaunch'),
    setAutoLaunch: (enabled: boolean) =>
      ipcRenderer.invoke('app:setAutoLaunch', { enabled }),
    quit: () => ipcRenderer.invoke('app:quit'),
    onLockRequest: (cb: (payload: unknown) => void) => {
      const handler = (_e: unknown, payload: unknown) => cb(payload);
      ipcRenderer.on('app:lock', handler);
      return () => {
        ipcRenderer.removeListener('app:lock', handler);
      };
    }
  },
  activity: {
    ping: () => ipcRenderer.send('activity:ping')
  },
  assets: {
    import: () => ipcRenderer.invoke('assets:import')
  },
  sync: {
    getConfig: () => ipcRenderer.invoke('sync:getConfig'),
    saveConfig: (config: unknown) => ipcRenderer.invoke('sync:saveConfig', config),
    testConnection: (config: unknown) =>
      ipcRenderer.invoke('sync:testConnection', config),
    push: () => ipcRenderer.invoke('sync:push'),
    pull: () => ipcRenderer.invoke('sync:pull'),
    getState: () => ipcRenderer.invoke('sync:getState'),
    setAuto: (enabled: boolean) => ipcRenderer.invoke('sync:setAuto', { enabled }),
    onProgress: (cb: (payload: unknown) => void) => {
      const handler = (_e: unknown, payload: unknown) => cb(payload);
      ipcRenderer.on('sync:progress', handler);
      return () => ipcRenderer.removeListener('sync:progress', handler);
    },
    onPulled: (cb: (payload: unknown) => void) => {
      const handler = (_e: unknown, payload: unknown) => cb(payload);
      ipcRenderer.on('sync:pulled', handler);
      return () => ipcRenderer.removeListener('sync:pulled', handler);
    },
    onState: (cb: (payload: unknown) => void) => {
      const handler = (_e: unknown, payload: unknown) => cb(payload);
      ipcRenderer.on('sync:state', handler);
      return () => ipcRenderer.removeListener('sync:state', handler);
    },
    onOpenModal: (cb: () => void) => {
      const handler = () => cb();
      ipcRenderer.on('sync:open-modal', handler);
      return () => {
        ipcRenderer.removeListener('sync:open-modal', handler);
      };
    },
    encryption: {
      getState: () => ipcRenderer.invoke('sync:encryption:getState'),
      enable: (password: string, remember: boolean) =>
        ipcRenderer.invoke('sync:encryption:enable', { password, remember }),
      disable: () => ipcRenderer.invoke('sync:encryption:disable'),
      unlock: (password: string) =>
        ipcRenderer.invoke('sync:encryption:unlock', { password }),
      lock: () => ipcRenderer.invoke('sync:encryption:lock'),
      changePassword: (
        oldPassword: string,
        newPassword: string,
        remember: boolean
      ) =>
        ipcRenderer.invoke('sync:encryption:changePassword', {
          oldPassword,
          newPassword,
          remember
        })
    }
  },
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    maximize: () => ipcRenderer.invoke('window:maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
    setLockedMode: (locked: boolean) =>
      ipcRenderer.invoke('window:setLockedMode', { locked })
  },
  updater: {
    getState: () => ipcRenderer.invoke('updater:getState'),
    check: () => ipcRenderer.invoke('updater:check'),
    download: () => ipcRenderer.invoke('updater:download'),
    install: () => ipcRenderer.invoke('updater:install'),
    onChange: (cb: (payload: unknown) => void) => {
      const handler = (_e: unknown, payload: unknown) => cb(payload);
      ipcRenderer.on('updater:state', handler);
      return () => ipcRenderer.removeListener('updater:state', handler);
    }
  }
};

contextBridge.exposeInMainWorld('api', api);
export type Api = typeof api;
