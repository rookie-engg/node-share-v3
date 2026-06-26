import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('Api', {
    async openFileDialog() {
        return await ipcRenderer.invoke('open-file-dialog');
    },
    async openFolderDialog() {
        return await ipcRenderer.invoke('open-folder-dialog');
    },
    invokeFilesDownload(filePaths, isDir) {
        ipcRenderer.send('send-files', filePaths, isDir);
    },
    getIfaces() {
        return ipcRenderer.invoke('get-interfaces');
    },
    getDestFolder() {
        return ipcRenderer.invoke('get-dest-folder');
    },
    openDestFolder() {
        ipcRenderer.send('open-dest-folder');
    },
    changeDestFolder() {
        return ipcRenderer.invoke('change-dest-folder');
    },
    getAutoAccept() {
        return ipcRenderer.invoke('get-autoaccept');
    },
    setAutoAccept(value) {
        return ipcRenderer.invoke('set-autoaccept', value);
    },
    respondUploadPermission(socketId, fileId, allowed) {
        ipcRenderer.send('respond-upload-permission', { socketId, fileId, allowed });
    },
    sendChatMessage(message) {
        ipcRenderer.send('send-chat-message', message);
    },
    
    // Listeners
    onInterfaces(callback) {
        const handler = (ev, ifaces) => callback(ifaces);
        ipcRenderer.on('interfaces', handler);
        return () => ipcRenderer.removeListener('interfaces', handler);
    },
    onClientsUpdated(callback) {
        const handler = (ev, clients) => callback(clients);
        ipcRenderer.on('clients-updated', handler);
        return () => ipcRenderer.removeListener('clients-updated', handler);
    },
    onChatMessage(callback) {
        const handler = (ev, msg) => callback(msg);
        ipcRenderer.on('chat-message', handler);
        return () => ipcRenderer.removeListener('chat-message', handler);
    },
    onRequestUploadPermission(callback) {
        const handler = (ev, data) => callback(data);
        ipcRenderer.on('request-upload-permission', handler);
        return () => ipcRenderer.removeListener('request-upload-permission', handler);
    },
    onUploadComplete(callback) {
        const handler = (ev, data) => callback(data);
        ipcRenderer.on('upload-complete', handler);
        return () => ipcRenderer.removeListener('upload-complete', handler);
    },
    onTransferProgress(callback) {
        const handler = (ev, percentage) => callback(percentage);
        ipcRenderer.on('uploadProgress', handler);
        return () => ipcRenderer.removeListener('uploadProgress', handler);
    }
});