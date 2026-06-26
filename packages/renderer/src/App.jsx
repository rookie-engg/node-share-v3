import React, { useState, useEffect, useRef } from 'react';
import './App.css';
import 'bootstrap/dist/css/bootstrap.min.css';
import 'bootstrap/dist/js/bootstrap.bundle.min.js';
import QRCode from 'qrcode';

function App() {
  const [destFolder, setDestFolder] = useState('');
  const [autoAccept, setAutoAccept] = useState(true);
  const [clients, setClients] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [transfers, setTransfers] = useState({});
  const [permissionRequest, setPermissionRequest] = useState(null);
  const [messageInput, setMessageInput] = useState('');
  
  // Connection / IP States
  const [port, setPort] = useState(8080);
  const [interfacesList, setInterfacesList] = useState([]);
  const [selectedIfaceIndex, setSelectedIfaceIndex] = useState(0);
  const [qrcode, setQrcode] = useState('');
  const [showQrCode, setShowQrCode] = useState(false);
  
  const chatEndRef = useRef(null);

  // Load Settings and dynamic details
  useEffect(() => {
    async function loadSettings() {
      const folder = await window.Api.getDestFolder();
      setDestFolder(folder);
      const auto = await window.Api.getAutoAccept();
      setAutoAccept(auto);
    }
    loadSettings();

    // Listen for connection details
    const cleanInterfaces = window.Api.onInterfaces(async (data) => {
      const { wifi, lan, port: activePort } = data;
      setPort(activePort);
      
      const list = [
        ...wifi.map(w => ({ ...w, type: 'wifi' })),
        ...lan.map(l => ({ ...l, type: 'lan' }))
      ];
      setInterfacesList(list);

      // Select default interface (first Wi-Fi, otherwise first LAN)
      let defaultIdx = list.findIndex(i => i.type === 'wifi');
      if (defaultIdx === -1) {
        defaultIdx = list.findIndex(i => i.type === 'lan');
      }
      if (defaultIdx === -1) defaultIdx = 0;
      
      if (list.length > 0 && defaultIdx < list.length) {
        setSelectedIfaceIndex(defaultIdx);
        const selected = list[defaultIdx];
        setShowQrCode(true);
        const qrUrl = await QRCode.toDataURL(`http://${selected.ip}:${activePort}`);
        setQrcode(qrUrl);
      } else {
        setShowQrCode(false);
      }
    });

    // Listen for active client sockets
    const cleanClients = window.Api.onClientsUpdated((activeClients) => {
      setClients(activeClients);
    });

    // Listen for incoming chat messages
    const cleanChat = window.Api.onChatMessage((msg) => {
      setChatMessages(prev => [...prev, msg]);
    });

    // Listen for upload permission requests
    const cleanPermissions = window.Api.onRequestUploadPermission((data) => {
      setPermissionRequest(data);
    });

    // Listen for finished uploads
    const cleanUploadComplete = window.Api.onUploadComplete((data) => {
      const { fileId, fileName, path } = data;
      setTransfers(prev => ({
        ...prev,
        [fileId]: {
          ...(prev[fileId] || { name: fileName, size: 0 }),
          status: 'completed',
          progress: 100,
          localPath: path
        }
      }));
    });

    // Cleanups
    return () => {
      cleanInterfaces();
      cleanClients();
      cleanChat();
      cleanPermissions();
      cleanUploadComplete();
    };
  }, []);

  // Sync scroll on new chat messages
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  const selectFiles = async () => {
    const { canceled, filePaths } = await window.Api.openFileDialog();
    if (canceled || !filePaths.length) return;
    
    // Add to transfers history
    filePaths.forEach(file => {
      const id = `${pathBasename(file)}-${Date.now()}`;
      setTransfers(prev => ({
        ...prev,
        [id]: { name: pathBasename(file), size: 0, type: 'download', status: 'pending', progress: 0 }
      }));
    });
    window.Api.invokeFilesDownload(filePaths, false);
  };

  const selectFolder = async () => {
    const { canceled, filePaths } = await window.Api.openFolderDialog();
    if (canceled || !filePaths.length) return;

    filePaths.forEach(file => {
      const id = `${pathBasename(file)}-${Date.now()}`;
      setTransfers(prev => ({
        ...prev,
        [id]: { name: pathBasename(file), size: 0, type: 'download', status: 'pending', progress: 0 }
      }));
    });
    window.Api.invokeFilesDownload(filePaths, true);
  };

  const changeDestFolder = async () => {
    const success = await window.Api.changeDestFolder();
    if (success) {
      const folder = await window.Api.getDestFolder();
      setDestFolder(folder);
    }
  };

  const handleIfaceChange = async (e) => {
    const idx = parseInt(e.target.value);
    setSelectedIfaceIndex(idx);
    const selected = interfacesList[idx];
    if (selected) {
      setShowQrCode(true);
      const qrUrl = await QRCode.toDataURL(`http://${selected.ip}:${port}`);
      setQrcode(qrUrl);
    } else {
      setShowQrCode(false);
    }
  };

  const toggleAutoAccept = async (e) => {
    const val = e.target.checked;
    await window.Api.setAutoAccept(val);
    setAutoAccept(val);
  };

  const sendChatMessage = (e) => {
    e.preventDefault();
    if (!messageInput.trim()) return;

    const message = {
      sender: 'desktop',
      text: messageInput.trim(),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setChatMessages(prev => [...prev, message]);
    window.Api.sendChatMessage(message);
    setMessageInput('');
  };

  const handlePermission = (allowed) => {
    if (!permissionRequest) return;
    
    const { socketId, fileId, relativePath, size } = permissionRequest;
    window.Api.respondUploadPermission(socketId, fileId, allowed);

    // Track in transfers queue
    setTransfers(prev => ({
      ...prev,
      [fileId]: {
        name: relativePath,
        size: size,
        type: 'upload',
        status: allowed ? 'transferring' : 'denied',
        progress: 0
      }
    }));

    setPermissionRequest(null);
  };

  const pathBasename = (filepath) => {
    const parts = filepath.replace(/\\/g, '/').split('/');
    return parts.pop() || parts.pop() || '';
  };

  const formatSize = (bytes) => {
    if (bytes === 0) return '0 B';
    if (!bytes) return '';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  return (
    <div className="container-fluid p-3">
      {/* Title */}
      <div className="text-center mb-3">
        <h2 className="title-gradient">Node Share v3</h2>
        <small className="text-secondary">Seamless Cross-Platform Share</small>
      </div>

      <div className="row g-3">
        {/* Left Side: Server QR and Settings */}
        <div className="col-md-5">
          {/* Connection QR Card */}
          <div className="glass-panel">
            <h5 className="mb-3 text-secondary-emphasis">Server Connection</h5>
            <div className="row align-items-center">
              <div className="col-5 text-center">
                {showQrCode ? (
                  <img
                    src={qrcode}
                    alt="Scan Me"
                    className="img-fluid border border-secondary rounded shadow-sm bg-white p-1"
                    style={{ maxHeight: '110px' }}
                  />
                ) : (
                  <div className="text-warning small">No Connection</div>
                )}
              </div>
              <div className="col-7">
                <div style={{ maxHeight: '110px', overflowY: 'auto' }} className="small text-secondary">
                  {interfacesList.length > 0 ? (
                    <div className="mb-2">
                      <label className="small text-secondary mb-1">Select Network</label>
                      <select 
                        className="form-select custom-input text-truncate font-monospace small" 
                        value={selectedIfaceIndex}
                        onChange={handleIfaceChange}
                      >
                        {interfacesList.map((item, idx) => (
                          <option key={idx} value={idx}>
                            {item.type === 'wifi' ? '📶' : '🔌'} [{item.type.toUpperCase()}] {item.name} ({item.ip})
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}
                  {interfacesList[selectedIfaceIndex] ? (
                    <div className="mt-2 text-info text-truncate font-monospace small">
                      http://{interfacesList[selectedIfaceIndex].ip}:{port}
                    </div>
                  ) : (
                    <span className="text-danger">Offline</span>
                  )}
                </div>
              </div>
            </div>
            {interfacesList[selectedIfaceIndex] && (
              <div className="mt-3 text-secondary small text-center p-2 border border-secondary border-opacity-25 rounded bg-dark bg-opacity-25">
                {interfacesList[selectedIfaceIndex].type === 'wifi' ? (
                  <span>📶 <strong>Wi-Fi Active:</strong> Connect your device to the same Wi-Fi network and scan the QR code to transfer.</span>
                ) : (
                  <span>🔌 <strong>LAN/Wired Active:</strong> Connect client to the same ethernet subnet or router network to transfer.</span>
                )}
              </div>
            )}
            <div className="mt-3 d-flex align-items-center justify-content-between">
              <span className="small text-secondary">Connected Devices:</span>
              <span className="badge bg-indigo-500 rounded-pill">{clients.length}</span>
            </div>
          </div>

          {/* Settings Panel */}
          <div className="glass-panel">
            <h5 className="mb-3 text-secondary-emphasis">Preferences</h5>
            
            {/* Upload Directory */}
            <div className="mb-3">
              <label className="form-label text-secondary small">Save Destination</label>
              <div className="input-group">
                <input
                  type="text"
                  className="form-control custom-input text-truncate font-monospace small"
                  value={destFolder}
                  readOnly
                />
                <button className="btn btn-indigo text-light btn-sm px-3" onClick={changeDestFolder}>
                  Browse
                </button>
              </div>
              <button className="btn btn-outline-secondary w-100 btn-sm mt-2" onClick={() => window.Api.openDestFolder()}>
                Open Folder 📁
              </button>
            </div>

            {/* Auto Accept Switch */}
            <div className="switch-container">
              <span className="text-secondary small">Auto-Accept Mobile Uploads</span>
              <label className="custom-switch">
                <input type="checkbox" checked={autoAccept} onChange={toggleAutoAccept} />
                <span className="switch-slider"></span>
              </label>
            </div>
          </div>
        </div>

        {/* Right Side: Chat & Transfers */}
        <div className="col-md-7">
          {/* Chat Window */}
          <div className="glass-panel">
            <h5 className="mb-3 text-secondary-emphasis">Session Chat</h5>
            <div className="chat-container">
              {chatMessages.length === 0 ? (
                <div className="text-center text-muted my-auto small">
                  Type a quick note or share links with client.
                </div>
              ) : (
                chatMessages.map((msg, idx) => (
                  <div
                    key={idx}
                    className={`chat-bubble ${msg.sender === 'desktop' ? 'sent' : 'received'}`}
                  >
                    <div>{msg.text}</div>
                    <div className="chat-bubble-meta">{msg.timestamp}</div>
                  </div>
                ))
              )}
              <div ref={chatEndRef} />
            </div>
            <form onSubmit={sendChatMessage} className="input-group">
              <input
                type="text"
                className="form-control custom-input"
                placeholder="Type a message..."
                value={messageInput}
                onChange={(e) => setMessageInput(e.target.value)}
              />
              <button className="btn btn-indigo text-light px-3" type="submit">
                Send
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Share Files/Folders Section */}
      <div className="row mt-3">
        <div className="col-12">
          <div className="glass-panel">
            <h5 className="mb-3 text-secondary-emphasis">Share Files to Client</h5>
            <div className="row g-2">
              <div className="col-6">
                <button className="btn btn-indigo text-light w-100 py-2" onClick={selectFiles}>
                  📁 Choose Files
                </button>
              </div>
              <div className="col-6">
                <button className="btn btn-success text-light w-100 py-2" onClick={selectFolder}>
                  📂 Choose Folder
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* File Transfer Tracker Queue */}
      <div className="row mt-3">
        <div className="col-12">
          <div className="glass-panel">
            <h5 className="mb-3 text-secondary-emphasis">Transfer History & Progress</h5>
            <div style={{ maxHeight: '200px', overflowY: 'auto' }}>
              {Object.keys(transfers).length === 0 ? (
                <div className="text-center text-muted py-4 small">
                  No active or past transfers in this session.
                </div>
              ) : (
                Object.entries(transfers).map(([id, transfer]) => (
                  <div key={id} className="transfer-card">
                    <div className="transfer-icon">
                      {transfer.type === 'upload' ? '📥' : '📤'}
                    </div>
                    <div className="transfer-info">
                      <div className="text-light text-truncate font-monospace small mb-1">
                        {transfer.name}
                      </div>
                      <div className="d-flex align-items-center justify-content-between small text-secondary">
                        <span>{formatSize(transfer.size)}</span>
                        <span className={`text-${transfer.status === 'completed' ? 'success' : transfer.status === 'denied' ? 'danger' : 'info'}`}>
                          {transfer.status}
                        </span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Incoming File Transfer Request Modal */}
      {permissionRequest && (
        <div className="permission-modal">
          <div className="modal-content-glass p-4 text-center">
            <h4 className="text-light mb-3">Incoming File</h4>
            <p className="text-secondary small font-monospace text-truncate">
              {permissionRequest.relativePath}
            </p>
            <p className="text-secondary small">
              Size: {formatSize(permissionRequest.size)}
            </p>
            <div className="d-flex justify-content-center gap-3 mt-4">
              <button className="btn btn-danger px-4" onClick={() => handlePermission(false)}>
                Decline
              </button>
              <button className="btn btn-success px-4" onClick={() => handlePermission(true)}>
                Accept
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
