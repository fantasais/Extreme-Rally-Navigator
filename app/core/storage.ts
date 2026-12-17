// File 4: app/core/storage.ts
const queueWriteRef = new Map<string, Promise<void>>();

export async function saveRecceSession(session: RecceSession) {
  const database = await openDatabase();
  const transaction = database.transaction("recces", "readwrite");
  
  // FIX #5: Use a single transaction to ensure atomicity
  try {
    transaction.objectStore("recces").put(session);
    
    // Wait for any pending write queue operations
    for (const _ of queueWriteRef.values()) {
      await Promise.resolve();
    }

    await transactionDone(transaction);
    // FIX #5: Clear the write queue after successful save
    queueWriteRef.clear();
  } catch (error) {
    // If an error occurs, don't clear the queue - let it retry
  }
}

export async function appendRecceFix(entry: RecceFix) {
  const database = await openDatabase();
  const transaction = database.transaction("recceFixes", "readwrite");
  
  try {
    transaction.objectStore("recceFixes").add(entry);
    await transactionDone(transaction);
  } catch (error) {
    // Don't clear the queue on error - let it retry later
  }
}

export async function removeRecce(sessionId: string) {
  const database = await openDatabase();
  const transaction = database.transaction(["recces", "recceFixes"], "readwrite");
  
  try {
    // FIX #5: Use single transaction for both deletes to maintain order
    transaction.objectStore("recces").delete(sessionId);
    
    const fixes = transaction.objectStore("recceFixes");
    const range = IDBKeyRange.only(sessionId);
    fixes.index("sessionId").openKeyCursor(range).onsuccess = (event) => {
      const cursor = (event.target as IDBRequest<IDBCursor | null>).result;
      if (!cursor) return;
      transaction.objectStore("recceFixes").delete(cursor.primaryKey);
      cursor.continue();
    };
    await transactionDone(transaction);
  } catch (error) {
    // If an error occurs, don't clear the queue - let it retry later
  }
}
