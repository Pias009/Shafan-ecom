"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import toast, { Toaster } from "react-hot-toast";
import { Plus, Trash2, Edit2, Copy, Search, Filter } from "lucide-react";
import { WelcomeOfferSetting } from "./_components/WelcomeOfferSetting";

interface Discount {
  id: string;
  code: string | null;
  name: string;
  description: string | null;
  discountType: string;
  value: number;
  countries: string[];
  active: boolean;
  status: string;
  applyToAll: boolean;
  brandIds?: string[];
  startDate: string | null;
  endDate: string | null;
  uses: number;
  maxUses: number | null;
  publishedAt: string | null;
  createdAt: string;
  _count?: {
    productDiscounts: number;
    categoryDiscounts: number;
  };
}

// What actually makes this discount's products show up on the Offers page.
function getScopeLabel(discount: Discount): { label: string; tone: "all" | "scoped" | "none" } {
  if (discount.applyToAll) return { label: "All Products", tone: "all" };
  const productCount = discount._count?.productDiscounts || 0;
  const categoryCount = discount._count?.categoryDiscounts || 0;
  const brandCount = discount.brandIds?.length || 0;
  const parts = [
    productCount > 0 && `${productCount} Product${productCount === 1 ? "" : "s"}`,
    brandCount > 0 && `${brandCount} Brand${brandCount === 1 ? "" : "s"}`,
    categoryCount > 0 && `${categoryCount} Categor${categoryCount === 1 ? "y" : "ies"}`,
  ].filter(Boolean);
  if (parts.length > 0) return { label: parts.join(", "), tone: "scoped" };
  return { label: "Not shown on Offers", tone: "none" };
}

export default function DiscountsPage() {
  const [discounts, setDiscounts] = useState<Discount[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const limit = 10;

  const fetchDiscounts = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: page.toString(),
        limit: limit.toString(),
        status: statusFilter,
      });
      if (searchTerm) {
        params.append("search", searchTerm);
      }

      const res = await fetch(`/api/admin/promotional/discounts?${params}`, {
        credentials: 'include'
      });
      
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          window.location.href = '/ueadmin/login';
          return;
        }
        throw new Error('Failed to fetch discounts');
      }
      
      const data = await res.json();
      setDiscounts(data.discounts || []);
      setTotal(data.pagination?.total || 0);
    } catch (error) {
      console.error("Error fetching discounts:", error);
      toast.error("Failed to load discounts");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDiscounts();
  }, [page, statusFilter, searchTerm]);

  const handleDelete = async (id: string) => {
    if (!deleteId || deleting) return;
    setDeleting(true);
    const target = discounts.find((d) => d.id === id);
    const label = target?.code || target?.name || "Discount";

    try {
      const res = await fetch(`/api/admin/promotional/discounts/${id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        const reason = [data.error, data.suggestion].filter(Boolean).join(". ");
        toast.error(`Couldn't delete ${label}${reason ? `: ${reason}` : ""}`, { duration: 7000 });
        setDeleteId(null);
        return;
      }
      toast.success(data.message || `${label} deleted`, { duration: data.archived ? 6000 : 3000 });
      setDeleteId(null);
      fetchDiscounts();
    } catch (error) {
      console.error("Error deleting discount:", error);
      toast.error(`Couldn't delete ${label}: network error, try again`);
    } finally {
      setDeleting(false);
    }
  };

  const pendingDelete = discounts.find((d) => d.id === deleteId);

  const handleCopyCode = (code: string | null) => {
    if (!code) {
      toast.error("No code to copy");
      return;
    }
    navigator.clipboard.writeText(code);
    toast.success(`Copied: ${code}`);
  };

  const getStatusBadge = (status: string) => {
    const colors = {
      ACTIVE: "bg-green-100 text-green-800",
      DRAFT: "bg-gray-100 text-gray-800",
      ARCHIVED: "bg-red-100 text-red-800",
    };
    return colors[status as keyof typeof colors] || "bg-gray-100 text-gray-800";
  };

  const formatDate = (date: string | null) => {
    if (!date) return "-";
    return new Date(date).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  };

  return (
    <div className="min-h-screen bg-gray-50 p-4 md:p-8">
      <Toaster />

      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-8">
          <div className="flex justify-between items-center mb-6">
            <h1 className="text-3xl font-bold text-gray-900">Discounts & Coupons</h1>
            <Link
              href="/ueadmin/discounts/new"
              className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 flex items-center gap-2"
            >
              <Plus size={20} />
              New Discount
            </Link>
          </div>

          <WelcomeOfferSetting />

          {/* Filters */}
          <div className="flex flex-col md:flex-row gap-4">
            <div className="flex-1 relative">
              <Search className="absolute left-3 top-3 text-gray-400" size={20} />
              <input
                type="text"
                placeholder="Search by name or code..."
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setPage(1);
                }}
                className="w-full pl-10 pr-4 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="flex items-center gap-2">
              <Filter size={20} className="text-gray-600" />
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="px-4 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="all">All Status</option>
                <option value="active">Active</option>
                <option value="draft">Draft</option>
                <option value="archived">Archived</option>
              </select>
            </div>
          </div>
        </div>

        {/* Table */}
        <div className="bg-white rounded-lg shadow overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-gray-500">Loading discounts...</div>
          ) : discounts.length === 0 ? (
            <div className="p-8 text-center text-gray-500">No discounts found</div>
          ) : (
            <>
              {/* Scrolls sideways when the screen is narrower than the table; the
                  Actions column stays pinned so Edit / Copy / Delete are always clickable. */}
              <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-100 border-b">
                  <tr>
                    <th className="px-6 py-3 text-left text-sm font-semibold text-gray-700">Name</th>
                    <th className="px-6 py-3 text-left text-sm font-semibold text-gray-700">Code</th>
                    <th className="px-6 py-3 text-left text-sm font-semibold text-gray-700">Type</th>
                    <th className="px-6 py-3 text-left text-sm font-semibold text-gray-700">Value</th>
                    <th className="px-6 py-3 text-left text-sm font-semibold text-gray-700">Countries</th>
                    <th className="px-6 py-3 text-left text-sm font-semibold text-gray-700">Offers Scope</th>
                    <th className="px-6 py-3 text-left text-sm font-semibold text-gray-700">Usage</th>
                    <th className="px-6 py-3 text-left text-sm font-semibold text-gray-700">Valid</th>
                    <th className="px-6 py-3 text-left text-sm font-semibold text-gray-700">Status</th>
                    <th className="sticky right-0 bg-gray-100 px-6 py-3 text-left text-sm font-semibold text-gray-700 shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.15)]">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {discounts.map((discount) => (
                    <tr key={discount.id} className="hover:bg-gray-50">
                      <td className="px-6 py-4 text-sm text-gray-900 font-medium">{discount.name}</td>
                      <td className="px-6 py-4 text-sm text-gray-600">
                        {discount.code ? (
                          <button
                            onClick={() => handleCopyCode(discount.code)}
                            className="text-blue-600 hover:text-blue-800 flex items-center gap-1"
                          >
                            {discount.code}
                            <Copy size={14} />
                          </button>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-600">
                        {discount.discountType === "PERCENTAGE" ? "%" : "$"}
                      </td>
                      <td className="px-6 py-4 text-sm font-semibold text-gray-900">
                        {discount.value}{discount.discountType === "PERCENTAGE" ? "%" : ""}
                      </td>
                      <td className="px-6 py-4 text-sm">
                        <div className="flex flex-wrap gap-1">
                          {discount.countries.slice(0, 2).map((c) => (
                            <span
                              key={c}
                              className="inline-block bg-blue-100 text-blue-800 text-xs px-2 py-1 rounded"
                            >
                              {c}
                            </span>
                          ))}
                          {discount.countries.length > 2 && (
                            <span className="inline-block bg-blue-100 text-blue-800 text-xs px-2 py-1 rounded">
                              +{discount.countries.length - 2}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4 text-sm">
                        {(() => {
                          const scope = getScopeLabel(discount);
                          const toneClass =
                            scope.tone === "all"
                              ? "bg-green-100 text-green-800"
                              : scope.tone === "scoped"
                              ? "bg-blue-100 text-blue-800"
                              : "bg-gray-100 text-gray-500";
                          return (
                            <span className={`inline-block px-2.5 py-1 rounded-full text-xs font-semibold ${toneClass}`}>
                              {scope.label}
                            </span>
                          );
                        })()}
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-600">
                        {discount.uses}/{discount.maxUses ? discount.maxUses : "∞"}
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-600">
                        {formatDate(discount.startDate)} to {formatDate(discount.endDate)}
                      </td>
                      <td className="px-6 py-4 text-sm">
                        <span className={`px-3 py-1 rounded-full text-xs font-semibold ${getStatusBadge(discount.status)}`}>
                          {discount.status}
                        </span>
                      </td>
                      <td className="sticky right-0 bg-white px-6 py-4 text-sm shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.15)]">
                        <div className="flex gap-3">
                        <Link
                          href={`/ueadmin/discounts/${discount.id}/edit`}
                          className="text-blue-600 hover:text-blue-800"
                        >
                          <Edit2 size={18} />
                        </Link>
                        <button
                          onClick={() => handleCopyCode(discount.code)}
                          className="text-green-600 hover:text-green-800"
                          title="Copy code"
                        >
                          <Copy size={18} />
                        </button>
                        <button
                          onClick={() => setDeleteId(discount.id)}
                          className="text-red-600 hover:text-red-800"
                          title="Delete"
                          aria-label={`Delete ${discount.code || discount.name}`}
                        >
                          <Trash2 size={18} />
                        </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>

              {/* Pagination */}
              <div className="px-6 py-4 border-t bg-gray-50 flex justify-between items-center">
                <div className="text-sm text-gray-600">
                  Page {page} of {Math.ceil(total / limit)} (Total: {total})
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => setPage(Math.max(1, page - 1))}
                    disabled={page === 1}
                    className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Previous
                  </button>
                  <button
                    onClick={() => setPage(page + 1)}
                    disabled={page >= Math.ceil(total / limit)}
                    className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      {deleteId && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-md flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg max-w-sm w-full p-6">
            <h3 className="text-lg font-semibold text-gray-900 mb-1">
              Delete {pendingDelete?.code ? <span className="font-mono">{pendingDelete.code}</span> : "discount"}?
            </h3>
            {pendingDelete?.name && <p className="text-sm text-gray-500 mb-4">{pendingDelete.name}</p>}
            <p className="text-gray-600 mb-6">
              If no order has used it, it's deleted permanently. If customers already used it, it's archived instead
              (switched off and moved to the Archived filter) so order history is kept.
            </p>
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => setDeleteId(null)}
                className="px-4 py-2 text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200"
              >
                Cancel
              </button>
              <button
                onClick={() => handleDelete(deleteId)}
                disabled={deleting}
                className="px-4 py-2 text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
