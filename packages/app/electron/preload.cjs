const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('rpgDesktop', Object.freeze({
  getWorld: () => ipcRenderer.invoke('rpg:get-world'),
  getSchedules: () => ipcRenderer.invoke('rpg:get-schedules'),
  secureStorageAvailable: () => ipcRenderer.invoke('rpg:secure-storage-available'),
  getApiKey: () => ipcRenderer.invoke('rpg:get-api-key'),
  setApiKey: (apiKey) => ipcRenderer.invoke('rpg:set-api-key', apiKey),
  getAppointments: () => ipcRenderer.invoke('rpg:get-appointments'),
  saveAppointment: (appointment) => ipcRenderer.invoke('rpg:save-appointment', appointment)
}));
