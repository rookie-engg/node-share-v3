import React, { useState, useEffect, useRef } from 'react';
import io from 'socket.io-client';
import './App.css';
import 'bootstrap/dist/css/bootstrap.min.css';

// Socket connection
const socket = io();

const CHUNK_SIZE = 1024 * 1024; // 1MB chunks

function App() {
  const [connectionStatus, setConnectionStatus] = useState(false);
  const [chatMessages, setChatMessages] = useState([]);
  const [messageInput, setMessageInput] = useState('');
  
  // Selection & Upload States
  const [filesToUpload, setFilesToUpload] = useState([]); // Array of { file, relativePath, size }
  const [transfers, setTransfers] = useState({}); // { [fileId]: { name, size, progress, status } }
  const [uploading, setUploading] = useState(false);
  
  // Shared Items to Download
  const [sharedItems, setSharedItems] = useState([]); // Items sent from desktop

  const chatEndRef = useRef(null);

  useEffect(() => {
    socket.on('connect', () => {
      setConnectionStatus(true);
    });

    socket.on('disconnect', () => {
      setConnectionStatus(false);
    });

    socket.on('chat-message', (msg) => {
      setChatMessages(prev => [...prev, msg]);
    });

    // Listen for incoming files/directories shared by desktop
    socket.on('downloadFiles', (items) => {
      setSharedItems(prev => [...prev, ...items]);
    });

    // Listen for file upload permission approvals
    socket.on('upload-permission-response', async (data) => {
      const { fileId, allowed } = data;
      if (allowed) {
        setTransfers(prev => ({
          ...prev,
          [fileId]: { ...prev[fileId], status: 'uploading' }
        }));
        startChunkedUpload(fileId);
      } else {
        setTransfers(prev => ({
          ...prev,
          [fileId]: { ...prev[fileId], status: 'declined' }
        }));
      }
    });

    return () => {
      socket.off('connect');
      socket.off('disconnect');
      socket.off('chat-message');
      socket.off('downloadFiles');
      socket.off('upload-permission-response');
    };
  }, [filesToUpload]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  const sendChatMessage = (e) => {
    e.preventDefault();
    if (!messageInput.trim()) return;

    const message = {
      sender: 'client',
      text: messageInput.trim(),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setChatMessages(prev => [...prev, message]);
    socket.emit('chat-message', message);
    setMessageInput('');
  };

  // Handle standard files selection
  const handleFileChange = (e) => {
    const list = Array.from(e.target.files).map(file => ({
      file,
      relativePath: file.name,
      size: file.size
    }));
    setFilesToUpload(list);
  };

  // Handle webkit directory folder selection
  const handleFolderChange = (e) => {
    const list = Array.from(e.target.files).map(file => ({
      file,
      relativePath: file.webkitRelativePath || file.name,
      size: file.size
    }));
    setFilesToUpload(list);
  };

  // Initiate upload permission request
  const startUpload = async () => {
    if (uploading || !filesToUpload.length) return;
    setUploading(true);

    for (const item of filesToUpload) {
      const { file, relativePath, size } = item;
      const fileId = `${cleanIdString(file.name)}-${file.size}-${file.lastModified}-${Date.now()}`;

      // Register transfer locally
      setTransfers(prev => ({
        ...prev,
        [fileId]: { name: relativePath, size, progress: 0, status: 'requesting_permission', fileRef: file }
      }));

      // Request permission
      socket.emit('request-upload-permission', {
        fileId,
        relativePath,
        size
      });
    }

    setFilesToUpload([]);
    setUploading(false);
  };

  const startChunkedUpload = async (fileId) => {
    const transfer = transfers[fileId];
    if (!transfer) return;
    const file = transfer.fileRef;

    try {
      // Query resume status
      const resStatus = await fetch(`/api/upload/status?fileId=${fileId}`);
      const { uploadedBytes } = await resStatus.json();

      let offset = uploadedBytes || 0;
      const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
      let chunkIndex = Math.floor(offset / CHUNK_SIZE);

      while (offset < file.size) {
        const chunk = file.slice(offset, offset + CHUNK_SIZE);
        const success = await uploadChunk(fileId, file.name, chunk, chunkIndex, totalChunks, offset, file.size);
        if (!success) {
          throw new Error('Chunk upload failed');
        }
        offset += chunk.size;
        chunkIndex++;
      }
    } catch (err) {
      console.error('Upload failed for fileId:', fileId, err);
      setTransfers(prev => ({
        ...prev,
        [fileId]: { ...prev[fileId], status: 'failed' }
      }));
    }
  };

  const uploadChunk = (fileId, name, chunk, index, totalChunks, offset, totalSize) => {
    return new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/upload/chunk', true);
      xhr.setRequestHeader('x-file-id', fileId);
      xhr.setRequestHeader('x-file-name', encodeURIComponent(name));
      xhr.setRequestHeader('x-chunk-index', String(index));
      xhr.setRequestHeader('x-total-chunks', String(totalChunks));
      xhr.setRequestHeader('x-chunk-size', String(chunk.size));
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');

      xhr.upload.onprogress = (ev) => {
        if (!ev.lengthComputable) return;
        const currentLoaded = offset + ev.loaded;
        const progress = Math.min(Math.round((currentLoaded * 100) / totalSize), 99);
        
        setTransfers(prev => ({
          ...prev,
          [fileId]: { ...prev[fileId], progress }
        }));
        
        socket.emit('transfer-progress', { fileId, progress });
      };

      xhr.onload = () => {
        if (xhr.status === 200) {
          const res = JSON.parse(xhr.responseText);
          if (res.status === 'completed') {
            setTransfers(prev => ({
              ...prev,
              [fileId]: { ...prev[fileId], progress: 100, status: 'completed' }
            }));
            socket.emit('transfer-progress', { fileId, progress: 100 });
          }
          resolve(true);
        } else {
          resolve(false);
        }
      };

      xhr.onerror = () => resolve(false);
      xhr.send(chunk);
    });
  };

  // Download logic (handles range requests and folders picker/zip fallbacks)
  const downloadItem = async (item) => {
    if (item.isDir) {
      // Check for Directory Access API support
      if ('showDirectoryPicker' in window) {
        try {
          const parentHandle = await window.showDirectoryPicker();
          const resMetadata = await fetch(`/api/folder-metadata?p=${encodeURIComponent(item.path)}`);
          const { folderName, files } = await resMetadata.json();

          // Create base folder
          const rootHandle = await parentHandle.getDirectoryHandle(folderName, { create: true });

          for (const file of files) {
            const pathParts = file.relativePath.split('/');
            const filename = pathParts.pop();
            
            // Create subdirectories recursively
            let currentDir = rootHandle;
            for (const part of pathParts) {
              currentDir = await currentDir.getDirectoryHandle(part, { create: true });
            }

            // Create file handle
            const fileHandle = await currentDir.getFileHandle(filename, { create: true });
            const writable = await fileHandle.createWritable();

            // Fetch and pipe
            const downloadUrl = `/api/download?p=${encodeURIComponent(file.absolutePath)}`;
            const response = await fetch(downloadUrl);
            await response.body.pipeTo(writable);
          }
          alert('Folder downloaded successfully!');
        } catch (err) {
          console.error('Directory download failed, falling back to ZIP:', err);
          // Fallback to standard ZIP
          triggerZipDownload(item);
        }
      } else {
        triggerZipDownload(item);
      }
    } else {
      // Standard file download
      const link = document.createElement('a');
      link.href = `/api/download?p=${encodeURIComponent(item.path)}`;
      link.download = item.name;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  };

  const triggerZipDownload = (item) => {
    const link = document.createElement('a');
    link.href = `/api/download?p=${encodeURIComponent(item.path)}`;
    link.download = `${item.name}.zip`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const cleanIdString = (str) => {
    return str.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase();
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
    <div className="container py-3">
      {/* Header */}
      <div className="text-center mb-3">
        <h3 className="title-gradient">Node Share Session</h3>
        <div className="status-badge">
          <span className={`indicator ${connectionStatus ? 'connected' : 'disconnected'}`}></span>
          <span className="text-secondary">{connectionStatus ? 'Connected to Host' : 'Disconnected'}</span>
        </div>
      </div>

      {/* Session Chat */}
      <div className="glass-panel">
        <h5 className="mb-3 text-secondary-emphasis">Chat & Notes</h5>
        <div className="chat-container">
          {chatMessages.length === 0 ? (
            <div className="text-center text-muted my-auto small">
              Connected! Share text notes or URLs directly.
            </div>
          ) : (
            chatMessages.map((msg, idx) => (
              <div
                key={idx}
                className={`chat-bubble ${msg.sender === 'client' ? 'sent' : 'received'}`}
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
            placeholder="Type note/link..."
            value={messageInput}
            onChange={(e) => setMessageInput(e.target.value)}
          />
          <button className="btn btn-primary px-3" type="submit">
            Send
          </button>
        </form>
      </div>

      {/* Upload files or folders */}
      <div className="glass-panel">
        <h5 className="mb-3 text-secondary-emphasis">Upload to Host</h5>
        
        {/* Toggle file/folder picker */}
        <div className="row g-2 mb-3">
          <div className="col-6">
            <label className="btn btn-outline-info w-100 btn-sm py-2">
              Select Files
              <input
                type="file"
                multiple
                className="d-none"
                onChange={handleFileChange}
              />
            </label>
          </div>
          <div className="col-6">
            <label className="btn btn-outline-warning w-100 btn-sm py-2">
              Select Folder
              <input
                type="file"
                webkitdirectory=""
                className="d-none"
                onChange={handleFolderChange}
              />
            </label>
          </div>
        </div>

        {filesToUpload.length > 0 && (
          <div className="mb-3">
            <span className="small text-secondary">Selected: {filesToUpload.length} items</span>
            <button className="btn btn-primary w-100 mt-2 py-2" onClick={startUpload}>
              🚀 Start Upload
            </button>
          </div>
        )}
      </div>

      {/* Received/Shared Files from Host */}
      {sharedItems.length > 0 && (
        <div className="glass-panel">
          <h5 className="mb-3 text-secondary-emphasis">Available for Download</h5>
          <div>
            {sharedItems.map((item, idx) => (
              <div key={idx} className="transfer-card">
                <div className="transfer-icon">{item.isDir ? '📁' : '📄'}</div>
                <div className="transfer-info">
                  <div className="text-light text-truncate font-monospace small">{item.name}</div>
                </div>
                <button className="btn btn-sm btn-indigo text-light" onClick={() => downloadItem(item)}>
                  Download
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Transfers progress queue */}
      {Object.keys(transfers).length > 0 && (
        <div className="glass-panel">
          <h5 className="mb-3 text-secondary-emphasis">Transfer Queue</h5>
          <div>
            {Object.entries(transfers).map(([id, transfer]) => (
              <div key={id} className="transfer-card flex-column align-items-stretch">
                <div className="d-flex justify-content-between small text-secondary mb-1">
                  <span className="text-light text-truncate font-monospace" style={{ maxWidth: '70%' }}>
                    {transfer.name}
                  </span>
                  <span>{formatSize(transfer.size)}</span>
                </div>
                <div className="d-flex justify-content-between align-items-center small text-secondary mb-1">
                  <span className="badge bg-secondary">{transfer.status}</span>
                  <span>{transfer.progress}%</span>
                </div>
                <div className="progress" style={{ height: '6px' }}>
                  <div
                    className="progress-bar progress-bar-striped progress-bar-animated progress-bar-glow"
                    style={{ width: `${transfer.progress}%` }}
                  ></div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
