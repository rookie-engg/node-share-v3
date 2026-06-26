import { networkInterfaces } from 'node:os';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';

// Parse macOS networksetup to find Wi-Fi devices
function getMacWifiInterfaces() {
    try {
        const output = execSync('networksetup -listallhardwareports', { encoding: 'utf8' });
        const wifiDevices = [];
        const blocks = output.split(/Hardware Port:/);
        for (const block of blocks) {
            if (block.toLowerCase().includes('wi-fi') || block.toLowerCase().includes('wireless')) {
                const match = block.match(/Device:\s*([a-z0-9]+)/i);
                if (match) {
                    wifiDevices.push(match[1]);
                }
            }
        }
        return wifiDevices;
    } catch {
        return ['en0']; // Standard fallback
    }
}

// Parse Windows netsh to find active Wi-Fi interfaces
function getWindowsWifiInterfaces() {
    try {
        const output = execSync('netsh wlan show interfaces', { encoding: 'utf8' });
        const wifiNames = [];
        const lines = output.split('\n');
        for (const line of lines) {
            if (line.toLowerCase().includes('name')) {
                const parts = line.split(':');
                if (parts.length > 1) {
                    wifiNames.push(parts[1].trim());
                }
            }
        }
        return wifiNames;
    } catch {
        return ['Wi-Fi']; // Standard fallback
    }
}

// Check Linux sysfs wireless directory
function isLinuxWifi(iface) {
    return fs.existsSync(`/sys/class/net/${iface}/wireless`) || 
           fs.existsSync(`/sys/class/net/${iface}/phy80211`);
}

export default function getClassifiedInterfaces() {
    const interfaces = networkInterfaces();
    const platform = os.platform();
    
    let macWifiDevices = [];
    let winWifiNames = [];
    
    if (platform === 'darwin') {
        macWifiDevices = getMacWifiInterfaces();
    } else if (platform === 'win32') {
        winWifiNames = getWindowsWifiInterfaces();
    }

    const wifi = [];
    const lan = [];

    for (const [ifname, addrs] of Object.entries(interfaces)) {
        const ipv4Addrs = addrs
            .filter(({ family, internal }) => family === 'IPv4' && !internal)
            .map(ifac => ifac.address);
            
        if (ipv4Addrs.length === 0) continue;

        let isWifi = false;
        
        if (platform === 'darwin') {
            isWifi = macWifiDevices.includes(ifname);
        } else if (platform === 'win32') {
            isWifi = winWifiNames.includes(ifname) || ifname.toLowerCase().includes('wi-fi') || ifname.toLowerCase().includes('wireless');
        } else if (platform === 'linux') {
            isWifi = isLinuxWifi(ifname) || ifname.toLowerCase().startsWith('wlan') || ifname.toLowerCase().startsWith('wlp');
        } else {
            isWifi = /wlan|wifi|wireless/i.test(ifname);
        }

        const details = {
            name: ifname,
            ips: ipv4Addrs,
            ip: ipv4Addrs[0]
        };

        if (isWifi) {
            wifi.push(details);
        } else {
            lan.push(details);
        }
    }

    return { wifi, lan };
}