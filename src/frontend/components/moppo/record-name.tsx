"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

type Ctx = { name: string | null; setName: (name: string | null) => void };

const RecordNameContext = createContext<Ctx>({ name: null, setName: () => {} });

/** Lets a record page tell the shell breadcrumb the record's name instead of its id. */
export function RecordNameProvider({ children }: { children: ReactNode }) {
  const [name, setName] = useState<string | null>(null);
  return <RecordNameContext.Provider value={{ name, setName }}>{children}</RecordNameContext.Provider>;
}

export function useRecordName() {
  return useContext(RecordNameContext).name;
}

export function RecordName({ name }: { name: string }) {
  const { setName } = useContext(RecordNameContext);
  useEffect(() => {
    setName(name);
    return () => setName(null);
  }, [name, setName]);
  return null;
}
