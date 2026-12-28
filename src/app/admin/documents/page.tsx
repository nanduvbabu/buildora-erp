'use client';

import { PageHeader } from '@/components/ui/PageHeader';
import { createCompanyFolder, deleteCompanyDocument, getCompanyDocuments, uploadCompanyFile } from '@/lib/services/companyDocumentService';
import { roleIn } from '@/lib/utils/roles';
import { FileCabinet, type Cabinet } from '@/features/FileCabinet';
import { useMe } from '@/features/ui';
import s from '@/features/features.module.css';

const cabinet: Cabinet = { bucket: 'company_documents', root: 'Company files', list: getCompanyDocuments, folder: createCompanyFolder, upload: uploadCompanyFile, remove: deleteCompanyDocument };

export default function CompanyFilesPage() {
  const me = useMe();
  return <div className={s.page}><PageHeader group="Administration" title="Company files" help="Policies, licences and forms that everyone in the company may read." /><FileCabinet cabinet={cabinet} canAdd={roleIn(me.role, 'HR_MANAGER')} canDelete={me.admin} /></div>;
}
