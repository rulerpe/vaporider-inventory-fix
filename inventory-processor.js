// ==UserScript==
// @name         Shopify Inventory History Processor
// @namespace    http://tampermonkey.net/
// @version      0.2
// @description  Process CSV inventory data by extracting "On hand" values from Shopify inventory history pages
// @author       You
// @match        https://admin.shopify.com/store/vaporider/*
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    // State keys for localStorage
    const STORAGE_KEYS = {
        CSV_DATA: 'inventoryProcessor_csvData',
        CURRENT_INDEX: 'inventoryProcessor_currentIndex',
        RESULTS: 'inventoryProcessor_results',
        IS_PROCESSING: 'inventoryProcessor_isProcessing',
        PROCESSING_START_TIME: 'inventoryProcessor_startTime'
    };

    // Get state from localStorage
    function getState() {
        return {
            csvData: JSON.parse(localStorage.getItem(STORAGE_KEYS.CSV_DATA) || '[]'),
            currentIndex: parseInt(localStorage.getItem(STORAGE_KEYS.CURRENT_INDEX) || '0'),
            results: JSON.parse(localStorage.getItem(STORAGE_KEYS.RESULTS) || '[]'),
            isProcessing: localStorage.getItem(STORAGE_KEYS.IS_PROCESSING) === 'true',
            startTime: localStorage.getItem(STORAGE_KEYS.PROCESSING_START_TIME)
        };
    }

    // Save state to localStorage
    function saveState(state) {
        localStorage.setItem(STORAGE_KEYS.CSV_DATA, JSON.stringify(state.csvData || []));
        localStorage.setItem(STORAGE_KEYS.CURRENT_INDEX, (state.currentIndex || 0).toString());
        localStorage.setItem(STORAGE_KEYS.RESULTS, JSON.stringify(state.results || []));
        localStorage.setItem(STORAGE_KEYS.IS_PROCESSING, (state.isProcessing || false).toString());
        if (state.startTime) {
            localStorage.setItem(STORAGE_KEYS.PROCESSING_START_TIME, state.startTime);
        }
    }

    // Clear processing state
    function clearProcessingState() {
        localStorage.removeItem(STORAGE_KEYS.IS_PROCESSING);
        localStorage.removeItem(STORAGE_KEYS.PROCESSING_START_TIME);
    }

    // Create UI
    function createUI() {
        const container = document.createElement('div');
        container.id = 'inventory-processor';
        container.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            width: 350px;
            background: white;
            border: 2px solid #2c5282;
            border-radius: 8px;
            padding: 20px;
            z-index: 10000;
            box-shadow: 0 4px 12px rgba(0,0,0,0.2);
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        `;

        container.innerHTML = `
            <h3 style="margin: 0 0 15px 0; color: #2c5282;">Inventory Processor</h3>

            <div style="margin-bottom: 15px;">
                <label style="display: block; margin-bottom: 5px; font-weight: bold;">Upload CSV:</label>
                <input type="file" id="csvFile" accept=".csv" style="width: 100%; padding: 5px;">
            </div>

            <div style="margin-bottom: 15px; display: flex; gap: 5px;">
                <button id="startProcessing" disabled style="
                    flex: 1;
                    padding: 10px;
                    background: #2c5282;
                    color: white;
                    border: none;
                    border-radius: 4px;
                    cursor: pointer;
                    font-size: 14px;
                ">Start Processing</button>
                <button id="pauseProcessing" style="
                    flex: 1;
                    padding: 10px;
                    background: #e53e3e;
                    color: white;
                    border: none;
                    border-radius: 4px;
                    cursor: pointer;
                    font-size: 14px;
                    display: none;
                ">Pause</button>
            </div>

            <div id="progress" style="margin-bottom: 15px;">
                <div style="margin-bottom: 5px; display: flex; justify-content: space-between;">
                    <span id="progressText">Ready</span>
                    <span id="timeElapsed" style="font-size: 11px; color: #666;"></span>
                </div>
                <div style="background: #e2e8f0; border-radius: 4px; height: 8px;">
                    <div id="progressBar" style="background: #2c5282; height: 100%; border-radius: 4px; width: 0%;"></div>
                </div>
            </div>

            <div id="status" style="font-size: 12px; color: #666; margin-bottom: 15px;"></div>

            <div style="margin-bottom: 15px;">
                <button id="exportResults" style="
                    width: 100%;
                    padding: 8px;
                    background: #38a169;
                    color: white;
                    border: none;
                    border-radius: 4px;
                    cursor: pointer;
                    font-size: 12px;
                " disabled>Export Results</button>
            </div>

            <div style="margin-bottom: 10px; text-align: center;">
                <button id="clearData" style="
                    padding: 5px 10px;
                    background: #e53e3e;
                    color: white;
                    border: none;
                    border-radius: 4px;
                    cursor: pointer;
                    font-size: 11px;
                    margin-right: 5px;
                ">Clear All Data</button>
                <button id="toggleUI" style="
                    padding: 5px 10px;
                    background: #718096;
                    color: white;
                    border: none;
                    border-radius: 4px;
                    cursor: pointer;
                    font-size: 11px;
                ">Minimize</button>
            </div>
        `;

        document.body.appendChild(container);
        return container;
    }

    // Parse CSV
    function parseCSV(csvText) {
        const lines = csvText.split('\n').filter(line => line.trim());
        const headers = lines[0].split(',').map(h => h.trim());

        const data = [];
        for (let i = 1; i < lines.length; i++) {
            const values = lines[i].split(',').map(v => v.trim());
            if (values.length >= headers.length) {
                const row = {};
                headers.forEach((header, index) => {
                    row[header] = values[index];
                });
                data.push(row);
            }
        }

        return data;
    }

    // Wait for element to exist
    function waitForElement(selector, timeout = 2000) {
        return new Promise((resolve, reject) => {
            const startTime = Date.now();

            function check() {
                const element = document.querySelector(selector);
                if (element) {
                    resolve(element);
                } else if (Date.now() - startTime > timeout) {
                    reject(new Error(`Element ${selector} not found within ${timeout}ms`));
                } else {
                    setTimeout(check, 100);
                }
            }

            check();
        });
    }

    // Extract inventory data from current page
    async function extractInventoryData() {
        try {
            // Wait for table to load
            await waitForElement('.Polaris-Table-TableRow');

            // Get all table rows
            const rows = document.querySelectorAll('.Polaris-Table-TableRow');

            let odooConnectorRowIndex = -1;

            // Find the oldest row with "Odoo shopify connector" (search from bottom to top)
            for (let i = rows.length - 1; i >= 0; i--) {
                const row = rows[i];
                const cells = row.querySelectorAll('.Polaris-Table-TableCell');

                if (cells.length >= 3) {
                    // Check the "Created by" column (aria-colindex="3")
                    const createdByCell = row.querySelector('[aria-colindex="3"] .Polaris-Table-TableCell__TableCellContent');
                    if (createdByCell && createdByCell.textContent.trim() === 'Odoo shopify connector') {
                        odooConnectorRowIndex = i;
                        break; // Found the oldest one
                    }
                }
            }

            let targetRow = null;
            let sourceDescription = '';

            if (odooConnectorRowIndex !== -1) {
                // Found "Odoo shopify connector" row - use the row below it
                if (odooConnectorRowIndex + 1 >= rows.length) {
                    throw new Error('No row exists below the "Odoo shopify connector" row');
                }
                targetRow = rows[odooConnectorRowIndex + 1];
                sourceDescription = 'row below Odoo shopify connector';
            } else {
                // No "Odoo shopify connector" row found - check if table has any rows
                if (rows.length === 0) {
                    throw new Error('Inventory history table is empty');
                }

                // Use the first (top) row as fallback
                targetRow = rows[0];
                sourceDescription = 'first row (fallback - no Odoo connector found)';
            }

            // Get the "On hand" value from the target row
            const onHandCell = targetRow.querySelector('[aria-colindex="7"] .Polaris-Table-TableCell__TableCellContent');

            if (!onHandCell) {
                throw new Error(`No "On hand" cell found in the ${sourceDescription}`);
            }

            // Extract the numeric value from the "On hand" cell
            const onHandSpans = onHandCell.querySelectorAll('span');
            let onHandValue = null;

            for (const span of onHandSpans) {
                const text = span.textContent.trim();
                // Look for the span that contains just the number (not the change amount in parentheses)
                if (/^\d+$/.test(text)) {
                    onHandValue = parseInt(text);
                    break;
                }
            }

            if (onHandValue === null) {
                throw new Error(`Could not extract numeric "On hand" value from ${sourceDescription}`);
            }

            console.log(`Extracted ${onHandValue} from ${sourceDescription}`);
            return onHandValue;

        } catch (error) {
            console.error('Error extracting inventory data:', error);
            throw error;
        }
    }

    // Check if current page is an inventory history page
    function isInventoryHistoryPage() {
        return window.location.href.includes('/inventory_history');
    }

    // Process current page (extract inventory data if we're on the right page)
    async function processCurrentPage() {
        const state = getState();

        if (!state.isProcessing || !isInventoryHistoryPage()) {
            return;
        }

        const currentItem = state.csvData[state.currentIndex];
        if (!currentItem) {
            return;
        }

        try {
            updateUI(state);

            // Wait a bit for page to fully load
            await new Promise(resolve => setTimeout(resolve, 500));

            // Extract the inventory data
            const onHandValue = await extractInventoryData();

            const result = {
                sku: currentItem.sku,
                location: currentItem.location,
                inventoryHistoryUrl: currentItem.inventoryHistoryUrl,
                inventoried_quantity: onHandValue,
                processed_at: new Date().toISOString(),
                status: 'success'
            };

            // Add result to state
            const newResults = [...state.results, result];
            const newIndex = state.currentIndex + 1;

            // Save updated state
            saveState({
                csvData: state.csvData,
                currentIndex: newIndex,
                results: newResults,
                isProcessing: true,
                startTime: state.startTime
            });

            console.log(`✓ Processed ${currentItem.sku}: Found ${onHandValue} units`);

            // Move to next item or complete processing
            if (newIndex >= state.csvData.length) {
                completeProcessing();
            } else {
                // Wait a bit, then navigate to next item
                setTimeout(() => {
                    navigateToNextItem();
                }, 500);
            }

        } catch (error) {
            console.error(`Error processing ${currentItem.sku}:`, error);

            const result = {
                sku: currentItem.sku,
                location: currentItem.location,
                inventoryHistoryUrl: currentItem.inventoryHistoryUrl,
                inventoried_quantity: null,
                processed_at: new Date().toISOString(),
                status: 'error',
                error: error.message
            };

            // Add result to state
            const newResults = [...state.results, result];
            const newIndex = state.currentIndex + 1;

            // Save updated state
            saveState({
                csvData: state.csvData,
                currentIndex: newIndex,
                results: newResults,
                isProcessing: true,
                startTime: state.startTime
            });

            // Move to next item or complete processing
            if (newIndex >= state.csvData.length) {
                completeProcessing();
            } else {
                // Wait a bit, then navigate to next item
                setTimeout(() => {
                    navigateToNextItem();
                }, 500);
            }
        }
    }

    // Navigate to next item in the list
    function navigateToNextItem() {
        const state = getState();
        if (!state.isProcessing) return;

        const nextItem = state.csvData[state.currentIndex];
        if (nextItem) {
            console.log(`Navigating to ${nextItem.sku}...`);
            window.location.href = nextItem.inventoryHistoryUrl;
        }
    }

    // Start processing from beginning or resume
    function startProcessing() {
        const state = getState();

        if (state.csvData.length === 0) {
            alert('Please upload a CSV file first');
            return;
        }

        // Initialize processing state
        const startIndex = state.isProcessing ? state.currentIndex : 0;
        saveState({
            csvData: state.csvData,
            currentIndex: startIndex,
            results: state.isProcessing ? state.results : [],
            isProcessing: true,
            startTime: state.startTime || new Date().toISOString()
        });

        updateUI(getState());

        // If we're already on an inventory history page and haven't processed it yet, process it
        if (isInventoryHistoryPage()) {
            const currentUrl = window.location.href;
            const expectedUrl = state.csvData[startIndex]?.inventoryHistoryUrl;

            if (currentUrl === expectedUrl) {
                processCurrentPage();
                return;
            }
        }

        // Navigate to first/next item
        navigateToNextItem();
    }

    // Pause processing
    function pauseProcessing() {
        const state = getState();
        saveState({
            ...state,
            isProcessing: false
        });

        updateUI(getState());
        alert('Processing paused. Click "Resume" to continue from where you left off.');
    }

    // Complete processing
    function completeProcessing() {
        const state = getState();
        clearProcessingState();

        updateUI({
            ...state,
            isProcessing: false
        });

        console.log(`✅ Processing complete! ${state.results.length} items processed.`);
        alert(`Processing complete! ${state.results.length} items processed. Click "Export Results" to download the data.`);
    }

    // Update UI based on current state
    function updateUI(state) {
        const statusEl = document.getElementById('status');
        const progressTextEl = document.getElementById('progressText');
        const progressBarEl = document.getElementById('progressBar');
        const timeElapsedEl = document.getElementById('timeElapsed');
        const startBtn = document.getElementById('startProcessing');
        const pauseBtn = document.getElementById('pauseProcessing');
        const exportBtn = document.getElementById('exportResults');

        if (!statusEl || !progressTextEl || !progressBarEl) return;

        const total = state.csvData.length;
        const completed = state.results.length;
        const current = state.currentIndex;

        // Update progress bar and text
        if (total > 0) {
            const percentage = (completed / total) * 100;
            progressBarEl.style.width = `${percentage}%`;
            progressTextEl.textContent = `Progress: ${completed}/${total}`;
        }

        // Update elapsed time
        if (state.startTime && timeElapsedEl) {
            const elapsed = Math.floor((new Date() - new Date(state.startTime)) / 1000);
            const minutes = Math.floor(elapsed / 60);
            const seconds = elapsed % 60;
            timeElapsedEl.textContent = `${minutes}:${seconds.toString().padStart(2, '0')}`;
        }

        // Update buttons and status
        if (state.isProcessing) {
            startBtn.textContent = 'Resume';
            startBtn.style.display = 'none';
            pauseBtn.style.display = 'block';
            statusEl.textContent = `Processing: ${current + 1}/${total} (${state.csvData[current]?.sku || 'Unknown'})`;
        } else {
            startBtn.textContent = completed > 0 ? 'Resume Processing' : 'Start Processing';
            startBtn.style.display = 'block';
            pauseBtn.style.display = 'none';

            if (completed === total && total > 0) {
                statusEl.textContent = `✅ Complete! ${completed} items processed.`;
            } else if (completed > 0) {
                statusEl.textContent = `⏸️ Paused at ${completed}/${total}. Click Resume to continue.`;
            } else {
                statusEl.textContent = total > 0 ? `Ready to process ${total} items.` : 'Upload CSV to begin.';
            }
        }

        // Enable/disable buttons
        startBtn.disabled = total === 0;
        exportBtn.disabled = completed === 0;
    }

    // Export results as CSV
    function exportResults() {
        const state = getState();
        if (state.results.length === 0) {
            alert('No results to export');
            return;
        }

        const headers = ['sku', 'location', 'inventoried_quantity', 'inventoryHistoryUrl', 'processed_at', 'status', 'error'];
        const csvContent = [
            headers.join(','),
            ...state.results.map(result =>
                headers.map(header => {
                    const value = result[header] || '';
                    return `"${value.toString().replace(/"/g, '""')}"`;
                }).join(',')
            )
        ].join('\n');

        const blob = new Blob([csvContent], { type: 'text/csv' });
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `inventory_results_${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
    }

    // Clear all data
    function clearAllData() {
        if (confirm('Are you sure you want to clear all data? This cannot be undone.')) {
            Object.values(STORAGE_KEYS).forEach(key => localStorage.removeItem(key));
            updateUI(getState());
            alert('All data cleared.');
        }
    }

    // Initialize UI and event listeners
    function init() {
        // Check if UI already exists
        if (document.getElementById('inventory-processor')) return;

        const container = createUI();

        // Load current state
        const state = getState();

        // File upload handler
        document.getElementById('csvFile').addEventListener('change', function(e) {
            const file = e.target.files[0];
            if (!file) return;

            const reader = new FileReader();
            reader.onload = function(e) {
                try {
                    const newCsvData = parseCSV(e.target.result);

                    // Save new CSV data to state
                    saveState({
                        csvData: newCsvData,
                        currentIndex: 0,
                        results: [],
                        isProcessing: false
                    });

                    updateUI(getState());
                } catch (error) {
                    alert('Error parsing CSV: ' + error.message);
                }
            };
            reader.readAsText(file);
        });

        // Start/Resume processing button
        document.getElementById('startProcessing').addEventListener('click', startProcessing);

        // Pause processing button
        document.getElementById('pauseProcessing').addEventListener('click', pauseProcessing);

        // Export results button
        document.getElementById('exportResults').addEventListener('click', exportResults);

        // Clear data button
        document.getElementById('clearData').addEventListener('click', clearAllData);

        // Minimize/maximize toggle
        let isMinimized = false;
        document.getElementById('toggleUI').addEventListener('click', function() {
            if (isMinimized) {
                Array.from(container.children).forEach((child, index) => {
                    if (index < container.children.length - 1) {
                        child.style.display = '';
                    }
                });
                this.textContent = 'Minimize';
                container.style.height = 'auto';
            } else {
                Array.from(container.children).forEach((child, index) => {
                    if (index < container.children.length - 1) {
                        child.style.display = 'none';
                    }
                });
                this.textContent = 'Maximize';
                container.style.height = '60px';
            }
            isMinimized = !isMinimized;
        });

        // Update UI with current state
        updateUI(state);

        // If we're currently processing and on an inventory history page, continue processing
        if (state.isProcessing && isInventoryHistoryPage()) {
            console.log('Resuming processing on page load...');
            setTimeout(() => {
                processCurrentPage();
            }, 1000); // Give page time to fully load
        }
    }

    // Initialize when page loads
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();